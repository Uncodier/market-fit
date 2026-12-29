import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import type { CatalogItem, CatalogItemSpec } from "@/app/types";
import { mergeParentIntoCatalogItem } from "@/app/catalog/product-details";
import { resolveVariantAxesForDisplay } from "@/app/catalog/variant-resolve";
import { loadChannelPriceMap } from "@/app/price-lists/apply-channel-prices";
import { applyBuyerPricesToItems } from "@/app/price-lists/buyer-prices";
import { applyStorefrontAvailability, listedOn } from "@/app/catalog/storefront-availability";
import { loadStorefrontDisplay } from "@/app/commerce/storefront-display";

const PDP_REVALIDATE_SECONDS = 60

function orderedSpecs(specs: CatalogItemSpec[] = []) {
  return specs.slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
    .flatMap(row => row.item_spec ? [row.item_spec] : [])
}

export function pdpCacheTag(itemId: string) {
  return `pdp:${itemId}`
}

type PdpLoadOptions = {
  publicOnly?: boolean
  siteId?: string
  requireMarketplace?: boolean
  requireStorefront?: boolean
}

type PdpCatalogItem = CatalogItem & {
  _buyerPriceBase?: { target_sale_price: number | null; currency: string | null }
  site?: {
    id: string
    name: string
    logo_url: string | null
    description?: string | null
    settings?: { default_locale?: string }
  } | null
}

export async function getPdpCatalogItem(itemId: string, options?: PdpLoadOptions) {
  const item = await unstable_cache(
    () => loadPdpCatalogItem(itemId, options),
    [
      "pdp-item-v4",
      itemId,
      options?.siteId || "",
      options?.requireMarketplace ? "m" : "",
      options?.requireStorefront ? "s" : "",
    ],
    { revalidate: PDP_REVALIDATE_SECONDS, tags: [pdpCacheTag(itemId)] }
  )()
  if (!item) return null
  if (options?.publicOnly) return item
  const children = item._shop?.children || []
  const [priced, ...pricedChildren] = await applyBuyerPricesToItems(
    [item, ...children], options?.requireMarketplace ? "marketplace" : "shop",
  )
  return { ...priced, _shop: { ...item._shop, children: pricedChildren } } as typeof item
}

async function loadPdpCatalogItem(itemId: string, options?: PdpLoadOptions) {
  const supabase = await createServiceClient(true, { access: 'public' });
  
  let query = supabase
    .from("catalog_items")
    .select(`
      *,
      site:sites!inner(id, name, logo_url, description),
      category:catalog_categories(name),
      raw_specs:catalog_item_specs(sort_order, item_spec:item_specs(*, category:item_spec_categories(*)))
    `)
    .is("site.archived_at", null)
    .eq("id", itemId)
    .eq("status", "active");
    
  if (options?.siteId) {
    query = query.eq("site_id", options.siteId);
  }
  
  if (options?.requireMarketplace || options?.requireStorefront) {
    query = applyStorefrontAvailability(query);
  }
  
  const { data: item, error } = await query.single();
  
  if (error || !item) return null;

  // Public child URLs inherit visibility only from a valid same-site parent.
  let parent: CatalogItem | null = null;
  if (item.parent_id) {
    let parentQuery = supabase.from("catalog_items").select(`
      *, raw_specs:catalog_item_specs(sort_order, item_spec:item_specs(*, category:item_spec_categories(*)))
    `).eq("id", item.parent_id).eq("site_id", item.site_id);
    if (options?.requireMarketplace || options?.requireStorefront) {
      parentQuery = applyStorefrontAvailability(parentQuery.eq("status", "active"));
    }
    const { data: parentRow, error: parentError } = await parentQuery.maybeSingle();
    if (parentError) throw new Error("Unable to load product parent");
    if (parentRow) parent = { ...parentRow, item_specs: orderedSpecs(parentRow.raw_specs || []) };
  }
  if (options?.requireMarketplace || options?.requireStorefront) {
    if (item.parent_id && !parent) return null;
    if (!listedOn(options.requireMarketplace ? "marketplace" : "shop", item, parent)) return null;
  }
  
  const channel = options?.requireMarketplace ? "marketplace" : "shop";

  // Price only the current listing and its actual children, never an entire site's list.
  const childResult = !item.parent_id ? await supabase.from("catalog_items").select("*")
    .eq("site_id", item.site_id).eq("parent_id", item.id).eq("status", "active")
    .eq("is_purchasable", true) : { data: [], error: null };
  if (childResult.error) throw new Error("Unable to load product variants");
  const childrenData = (childResult.data || []) as CatalogItem[];

  const [priceData, { data: inventoryLevels }, { data: settings }] = await Promise.all([
    loadChannelPriceMap(supabase, [item.site_id], channel, [item.id, ...childrenData.map(child => child.id)]),
    supabase
      .from("inventory_levels")
      .select("quantity")
      .eq("catalog_item_id", item.id),
    supabase
      .from("settings")
      .select("commerce, default_locale")
      .eq("site_id", item.site_id)
      .single()
  ]);

  const finalPrice =
    priceData.priceByItemId.get(item.id) ?? item.target_sale_price;

  let sellable = true;
  let availableQty: number | undefined = undefined;

  const commerceSettings = settings?.commerce || { stock_shortage_policy: 'allow' };
  const policy = commerceSettings.stock_shortage_policy || 'allow';

  if (item.availability_mode === 'manual') {
    sellable = item.availability_status === 'available';
  } else if (item.availability_mode === 'inventory') {
    availableQty = inventoryLevels?.reduce((acc: number, level: { quantity: number }) => acc + Number(level.quantity), 0) || 0;
    sellable = (availableQty ?? 0) > 0 || policy !== 'block';
  }

  // Load child SKUs for any parent listing (axes may be missing on legacy data)
  let children: CatalogItem[] = [];
  let variantAxes = item.metadata?.variant_axes || [];
  if (!item.parent_id) {
    const pricedChildren = ((childrenData || []) as CatalogItem[]).map((child) => ({
      ...child,
      _buyerPriceBase: { target_sale_price: child.target_sale_price ?? null, currency: child.currency ?? null },
      currency: priceData.priceByItemId.has(child.id)
        ? priceData.currencyBySiteId.get(item.site_id) || child.currency : child.currency,
      target_sale_price:
        priceData.priceByItemId.get(child.id) ?? child.target_sale_price,
    }));

    const resolved = resolveVariantAxesForDisplay(item as CatalogItem, pricedChildren);
    children = resolved.children;
    variantAxes = resolved.axes;
  }
  
  const hasVariants = children.length > 0 || variantAxes.length > 0;
  
  if (item.is_purchasable === false && !hasVariants) {
    sellable = false;
  }

  const siteRow = item.site as {
    id: string
    name: string
    logo_url: string | null
    description?: string | null
  } | null | undefined
  const defaultLocale =
    (settings as { default_locale?: string } | null)?.default_locale || undefined

  const categoryName = Array.isArray(item.category)
    ? item.category[0]?.name
    : item.category?.name
  const siteDescription = siteRow?.description || null

  const displayMap = await loadStorefrontDisplay(supabase, [item, ...children]);
  const parentDisplay = displayMap.get(item.id);

  // We should also attach display data to children? The UI only reads from the top-level _shop mostly,
  // but if children need it, we'll map them.
  const childrenWithDisplay = children.map(c => {
    return {
      ...c,
      _shop: {
        ...c._shop,
        ...(displayMap.get(c.id) || {})
      }
    }
  })

  const withSpecs: PdpCatalogItem = {
    ...item,
    _buyerPriceBase: { target_sale_price: item.target_sale_price ?? null, currency: item.currency ?? null },
    currency: priceData.priceByItemId.has(item.id)
      ? priceData.currencyBySiteId.get(item.site_id) || item.currency : item.currency,
    metadata: {
      ...(item.metadata || {}),
      variant_axes: variantAxes,
    },
    site: siteRow
      ? {
          ...siteRow,
          settings: {
            default_locale: defaultLocale,
          },
        }
      : siteRow,
    item_specs: orderedSpecs(item.raw_specs || []),
    target_sale_price: finalPrice,
    _shop: {
      categoryName,
      siteDescription,
      sellable: hasVariants ? false : sellable,
      availableQty,
      children: childrenWithDisplay,
      hasVariants,
      ...(parentDisplay || {}),
    }
  };

  return mergeParentIntoCatalogItem(withSpecs, parent);
}

/** Lightweight PDP row for generateMetadata so loading.tsx can paint while the full item loads. */
export async function getPdpShareItem(
  itemId: string,
  options?: { requireMarketplace?: boolean; requireStorefront?: boolean },
) {
  return unstable_cache(
    () => loadPdpShareItem(itemId, options),
    [
      "pdp-share-v2",
      itemId,
      options?.requireMarketplace ? "m" : "",
      options?.requireStorefront ? "s" : "",
    ],
    { revalidate: PDP_REVALIDATE_SECONDS, tags: [pdpCacheTag(itemId)] }
  )()
}

async function loadPdpShareItem(
  itemId: string,
  options?: { requireMarketplace?: boolean; requireStorefront?: boolean },
) {
  const supabase = await createServiceClient(true, { access: 'public' })
  let query = supabase
    .from("catalog_items")
    .select("name, description, image_url, metadata, site_id, parent_id, is_shop_listed, is_marketplace_listed, site:sites!inner(name)")
    .is("site.archived_at", null)
    .eq("id", itemId)
    .eq("status", "active")

  if (options?.requireMarketplace || options?.requireStorefront) {
    query = applyStorefrontAvailability(query)
  }

  const { data, error } = await query.maybeSingle()
  if (error || !data) return null
  if (options?.requireMarketplace || options?.requireStorefront) {
    const parent = data.parent_id ? await applyStorefrontAvailability(supabase.from("catalog_items")
      .select("is_shop_listed, is_marketplace_listed").eq("id", data.parent_id)
      .eq("site_id", data.site_id).eq("status", "active")).maybeSingle() : null
    if (data.parent_id && (parent?.error || !parent?.data)) return null
    if (!listedOn(options.requireMarketplace ? "marketplace" : "shop", data, parent?.data)) return null
  }
  return data
}