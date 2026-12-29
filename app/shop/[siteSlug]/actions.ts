"use server"

import { unstable_cache } from "next/cache";
import { getSiteInfoBySlug } from "@/app/book/actions";
import { listPublicLocations } from "@/app/inventory/actions";
import { createServiceClient } from "@/lib/supabase/server";
import {
  SHOP_CACHE_REVALIDATE_SECONDS,
  SHOP_PAGE_SIZE,
  SHOP_UNCATEGORIZED_NAME,
  shopCacheTag,
  shopSlugCacheTag,
} from "./shop-catalog-shared";
import { getShopCategoryOffsets } from "./shop-category-offsets";
import { loadChannelPriceMap } from "@/app/price-lists/apply-channel-prices";
import { applyBuyerPricesToItems } from "@/app/price-lists/buyer-prices";
import { loadVariantListingPreviews } from "@/app/catalog/variant-resolve";
import { applyStorefrontAvailability } from "@/app/catalog/storefront-availability";
import { loadStorefrontDisplay } from "@/app/commerce/storefront-display";
import { loadShopRequiredModifierIds } from "./shop-required-modifiers";
import { loadShopSearch } from "./search-catalog";
import { enrichSelfServiceInventory } from "./self-service-catalog";

export { getShopCategoryOffsets };

/** Keep getShopCatalog + getShopCategoryOffsets on the same key order. */
function applyShopCatalogOrder<T extends { order: (...args: any[]) => T }>(query: T): T {
  return query
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    // Stable tiebreaker so range() pages cannot skip/duplicate rows.
    .order("id", { ascending: true });
}

const SHOP_SITE_MISS = "SHOP_SITE_MISS";

export async function getShopSite(slug: string) {
  try {
    return await unstable_cache(
      async () => {
        const site = await getSiteInfoBySlug(slug);
        if (!site) {
          // Do not persist a miss: a timeout or stale lookup would 404 the shop
          // until the Data Cache key expires (and keys survive deploys).
          throw new Error(SHOP_SITE_MISS);
        }
        return site;
      },
      // v2: bust cached nulls from the name-slug lookup
      ["shop-site-v2", slug],
      {
        revalidate: SHOP_CACHE_REVALIDATE_SECONDS,
        tags: [shopSlugCacheTag(slug)],
      }
    )();
  } catch (error) {
    if (error instanceof Error && error.message === SHOP_SITE_MISS) return null;
    throw error;
  }
}

function categoryNameFromJoin(category: unknown): string | null {
  const cat = Array.isArray(category) ? category[0] : category;
  return (cat as { name?: string | null } | null)?.name || null;
}

async function enrichShopItems(siteId: string, items: any[], supabase: Awaited<ReturnType<typeof createServiceClient>>) {
  const [priceData, levelsRes, settingsRes, variantPreviews, siteRes, displayMap, requiredModifierIds] = await Promise.all([
    loadChannelPriceMap(supabase, [siteId], "shop", items.map(item => item.id)),
    supabase.from("inventory_levels").select("catalog_item_id, quantity").eq("site_id", siteId).in("catalog_item_id", items.map(item => item.id)),
    supabase.from("settings").select("commerce, currency").eq("site_id", siteId).maybeSingle(),
    loadVariantListingPreviews(
      supabase,
      items.map((item) => ({ id: item.id, name: item.name }))
    ),
    supabase.from("sites").select("description").eq("id", siteId).maybeSingle(),
    loadStorefrontDisplay(supabase, items),
    loadShopRequiredModifierIds(supabase, siteId, items),
  ]);

  const inventoryMap = new Map<string, number>();
  for (const level of levelsRes.data || []) {
    inventoryMap.set(
      level.catalog_item_id,
      (inventoryMap.get(level.catalog_item_id) || 0) + Number(level.quantity)
    );
  }

  const policy = (settingsRes.data?.commerce as any)?.stock_shortage_policy || "allow";
  const siteDescription = siteRes.data?.description || null;

  return items.map((item) => {
    let sellable = true;
    let availableQty: number | undefined;

    if (item.availability_mode === "manual") {
      sellable = item.availability_status === "available";
    } else if (item.availability_mode === "inventory") {
      availableQty = inventoryMap.get(item.id) || 0;
      sellable = availableQty > 0 || policy !== "block";
    }

    const preview = variantPreviews.get(item.id)
    const hasVariants =
      Boolean(preview?.hasVariants) ||
      Boolean(item.metadata?.variant_axes?.length && item.is_purchasable === false);

    // If item is explicitly marked as not purchasable and it doesn't have variants, 
    // it shouldn't be sellable.
    if (item.is_purchasable === false && !hasVariants) {
      sellable = false;
    }

    const mappedPrice = priceData.priceByItemId.get(item.id);
    const listCurrency = priceData.currencyBySiteId.get(siteId);
    
    const displayData = displayMap.get(item.id);

    return {
      ...item,
      _buyerPriceBase: { target_sale_price: item.target_sale_price ?? null, currency: item.currency ?? null },
      currency:
        (mappedPrice != null ? listCurrency : item.currency) ||
        item.currency ||
        listCurrency ||
        settingsRes.data?.currency ||
        "USD",
      item_specs: ((item as any).raw_specs || [])
        .sort((a: any, b: any) => (a.sort_order || 0) - (b.sort_order || 0))
        .map((cis: any) => cis.item_spec)
        .filter(Boolean),
      target_sale_price: mappedPrice ?? item.target_sale_price,
      _shop: {
        categoryName: categoryNameFromJoin(item.category),
        siteDescription,
        sellable,
        availableQty,
        hasVariants,
        hasRequiredModifiers: requiredModifierIds.has(item.id),
        variantLabels: preview?.labels || [],
        ...(displayData || {}),
      },
    };
  });
}

export async function getShopCategories(siteId: string) {
  const offsets = await getShopCategoryOffsets(siteId);
  return offsets
    .map((o) => o.name)
    .filter((name) => name !== SHOP_UNCATEGORIZED_NAME);
}

export async function getShopCatalog(
  siteId: string,
  options: {
    page?: number
    pageSize?: number
    offset?: number
    search?: string
    category?: string
    selfServiceLocationId?: string
  } = {}
) {
  const {
    pageSize = SHOP_PAGE_SIZE,
    search = "",
    category = "all",
  } = options;
  const offset =
    typeof options.offset === "number"
      ? Math.max(0, options.offset)
      : Math.max(0, ((options.page || 1) - 1) * pageSize);
  const page = Math.floor(offset / pageSize) + 1;

  if (search.trim()) {
    try {
      const result = await loadShopSearch({ siteId, search, category, offset, pageSize }, enrichShopItems);
      const data = options.selfServiceLocationId ? await enrichSelfServiceInventory(siteId, options.selfServiceLocationId, result.data) : result.data;
      return { ...result, data: options.selfServiceLocationId ? data : await applyBuyerPricesToItems(data, "shop") };
    } catch {
      return { data: [], count: 0, totalPages: 0, page, pageSize, offset,
        error: "Unable to search this shop. Please try again." };
    }
  }

  const catalog = await unstable_cache(
    async () => {
      const supabase = await createServiceClient(true, { access: 'public' });

      let query = supabase
        .from("catalog_items")
        .select(
          `
      *,
      category:catalog_categories(name, sort_order),
      raw_specs:catalog_item_specs(sort_order, item_spec:item_specs(*, category:item_spec_categories(*)))
    `,
          { count: "exact" }
        )
        .eq("site_id", siteId)
        .eq("status", "active")
        .eq("is_shop_listed", true)
        .is("parent_id", null);

      query = applyStorefrontAvailability(query);

      if (category !== "all" && category !== SHOP_UNCATEGORIZED_NAME) {
        const { data: cats } = await supabase
          .from("catalog_categories")
          .select("id")
          .eq("site_id", siteId)
          .eq("name", category);
        const catIds = (cats || []).map((c: { id: string }) => c.id);
        if (catIds.length === 0) {
          return { data: [], count: 0, totalPages: 0, page, pageSize, offset };
        }
        query = query.in("category_id", catIds);
      } else if (category === SHOP_UNCATEGORIZED_NAME) {
        query = query.is("category_id", null);
      }

      const from = offset;
      const to = offset + pageSize - 1;

      query = applyShopCatalogOrder(query).range(from, to);

      const { data: items, count, error } = await query;

      if (error || !items) {
        return { data: [], count: 0, totalPages: 0, page, pageSize, offset, error: error?.message };
      }

      const enrichedItems = await enrichShopItems(siteId, items, supabase);
      const scopedItems = options.selfServiceLocationId
        ? await enrichSelfServiceInventory(siteId, options.selfServiceLocationId, enrichedItems, supabase) : enrichedItems;

      return {
        data: scopedItems,
        count: count || 0,
        totalPages: count ? Math.ceil(count / pageSize) : 0,
        page,
        pageSize,
        offset,
      };
    },
    // Include required modifier selection flags in cached listing data.
    ["shop-catalog-v12", siteId, String(offset), String(pageSize), search, category, options.selfServiceLocationId || ""],
    {
      revalidate: SHOP_CACHE_REVALIDATE_SECONDS,
      tags: [shopCacheTag(siteId)],
    }
  )();
  // Keep session-derived prices outside the shared public catalog cache.
  return { ...catalog, data: options.selfServiceLocationId ? catalog.data : await applyBuyerPricesToItems(catalog.data, "shop") };
}

export async function getShopCatalogSize(siteId: string) {
  return unstable_cache(
    async () => {
      const supabase = await createServiceClient(true, { access: 'public' });
      const { count } = await applyStorefrontAvailability(
        supabase
          .from("catalog_items")
          .select("id", { count: "exact", head: true })
          .eq("site_id", siteId)
          .eq("status", "active")
          .eq("is_shop_listed", true)
          .is("parent_id", null)
      );
      return count || 0;
    },
    ["shop-catalog-size-v2", siteId],
    {
      revalidate: SHOP_CACHE_REVALIDATE_SECONDS,
      tags: [shopCacheTag(siteId)],
    }
  )();
}

export async function getShopItemsByIds(siteId: string, ids: string[]) {
  if (!ids || ids.length === 0) return { data: [] };
  const sortedIds = [...ids].sort();

  const cached = await unstable_cache(
    async () => {
      const supabase = await createServiceClient(true, { access: 'public' });

      const { data: items, error } = await supabase
        .from("catalog_items")
        .select(`
      *,
      category:catalog_categories(name),
      raw_specs:catalog_item_specs(sort_order, item_spec:item_specs(*, category:item_spec_categories(*)))
    `)
        .eq("site_id", siteId)
        .eq("is_shop_listed", true)
        .eq("status", "active")
        .in("id", sortedIds);

      if (error || !items) return { data: [] as any[], error: error?.message };

      const enriched = await enrichShopItems(siteId, items, supabase);
      return { data: enriched, error: undefined as string | undefined };
    },
    ["shop-items-by-ids-v10", siteId, sortedIds.join(",")],
    {
      revalidate: SHOP_CACHE_REVALIDATE_SECONDS,
      tags: [shopCacheTag(siteId)],
    }
  )();

  const priced = await applyBuyerPricesToItems(cached.data, "shop");
  const byId = new Map(priced.map((item: any) => [item.id, item]));
  return {
    data: ids.map((id) => byId.get(id)).filter(Boolean),
    error: cached.error,
  };
}

export type ShopOwnedAccess = {
  catalogItemId: string;
  canBook: boolean;
};

export async function getShopUserOwnedItems(siteId: string): Promise<ShopOwnedAccess[]> {
  const { createClient } = await import("@/lib/supabase/server");
  // Always skip demo: shop is a real commerce surface and the demo mock
  // client breaks / loops when mixed with live site IDs.
  const supabase = await createClient(true);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const now = new Date().toISOString();
  
  // 1. Get active entitlements (excluding those granted by subscriptions since the subscription itself is shown)
  const { data: entitlements } = await supabase
    .from('entitlements')
    .select('catalog_item_id')
    .eq('site_id', siteId)
    .eq('buyer_user_id', user.id)
    .eq('status', 'active')
    .neq('source_type', 'subscription')
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .or(`uses_remaining.is.null,uses_remaining.gt.0`);
    
  // 2. Get active subscriptions
  const { data: subscriptions } = await supabase
    .from('subscriptions')
    .select('catalog_item_id')
    .eq('site_id', siteId)
    .eq('buyer_user_id', user.id)
    .eq('status', 'active');
    
  const ownedIds = new Set<string>();
  entitlements?.forEach((e: any) => ownedIds.add(e.catalog_item_id!));
  subscriptions?.forEach((s: any) => ownedIds.add(s.catalog_item_id!));
  
  const ownedArray = Array.from(ownedIds);
  if (ownedArray.length === 0) return [];

  // Direct: owned catalog items that are themselves reservable (plan-as-calendar / owned service)
  const { data: ownedCatalog } = await supabase
    .from('catalog_items')
    .select('id, is_reservation')
    .in('id', ownedArray);

  const reservableOwned = new Set(
    (ownedCatalog || []).filter((c: any) => c.is_reservation).map((c: any) => c.id)
  );

  // Plans → passes they grant (pass may or may not already be in ownedArray)
  const { data: planItems } = await supabase
    .from('subscription_plan_items')
    .select('plan_catalog_item_id, digital_catalog_item_id')
    .in('plan_catalog_item_id', ownedArray);

  const planPassIds = (planItems || [])
    .map((pi: any) => pi.digital_catalog_item_id)
    .filter(Boolean);

  const passIdsToCheck = Array.from(new Set([...ownedArray, ...planPassIds]));

  // Indirect: passes with at least one redeemable (calendar on plan or another service)
  const { data: passRedeemables } = await supabase
    .from('pass_redeemable_items')
    .select('pass_catalog_item_id')
    .in('pass_catalog_item_id', passIdsToCheck);

  const passesWithRedeemables = new Set(
    (passRedeemables || []).map((r: any) => r.pass_catalog_item_id)
  );

  const plansWithBookablePasses = new Set<string>();
  (planItems || []).forEach((pi: any) => {
    if (passesWithRedeemables.has(pi.digital_catalog_item_id)) {
      plansWithBookablePasses.add(pi.plan_catalog_item_id);
    }
  });

  return ownedArray.map(id => ({
    catalogItemId: id,
    canBook:
      reservableOwned.has(id) ||
      passesWithRedeemables.has(id) ||
      plansWithBookablePasses.has(id),
  }));
}

export async function getShopLocations(siteId: string) {
  return unstable_cache(
    async () => listPublicLocations(siteId),
    ["shop-locations", siteId],
    {
      revalidate: SHOP_CACHE_REVALIDATE_SECONDS,
      tags: [shopCacheTag(siteId)],
    }
  )();
}
