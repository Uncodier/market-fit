"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { CatalogCategory, CatalogItem, CatalogItemSpec } from "@/app/types";
import type { CatalogAvailabilityRow, CatalogListParams, CatalogListResponse } from "./types";
import { readCatalogItems } from "./list-items";
import { shopCacheTag } from "@/app/shop/[siteSlug]/shop-catalog-shared";
import { pdpCacheTag } from "@/app/commerce/pdp-actions";
import { z } from 'zod';
import { requireRowEdit } from '@/lib/permissions/require-row-edit';

export async function listCatalogCategories(siteId: string, status: 'active' | 'archived' | 'all' = 'active') {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("catalog_categories")
      .select("*")
      .eq("site_id", siteId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    if (error) {
      console.error("Error fetching categories:", error);
      return { data: [], error: error.message };
    }
    
    const categories = (data || []) as CatalogCategory[];
    return { data: status === 'all' ? categories : categories.filter(category => (category.status || 'active') === status) };
  } catch (error) {
    return { data: [], error: error instanceof Error ? error.message : "Could not load categories" };
  }
}

export async function upsertCatalogCategory(category: { id?: string, site_id: string, name: string, description?: string, income_account_key?: string | null, cogs_account_key?: string | null }) {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("catalog_categories")
      .upsert({
        ...category,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) return { error: error.message };
    return { data };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save category" };
  }
}

export async function listCatalogItems(params: CatalogListParams): Promise<CatalogListResponse> {
  return readCatalogItems(params);
}

export async function getCatalogItem(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("catalog_items")
    .select("*, parent:parent_id(name,site_id,status,is_shop_listed,is_marketplace_listed,availability_mode,availability_status), raw_specs:catalog_item_specs(sort_order, item_spec:item_specs(*, category:item_spec_categories(*)))")
    .eq("id", id)
    .single();

  if (error) {
    return { error: error.message };
  }

  if (data?.parent && data.parent.site_id !== data.site_id) data.parent = null
  if (data?.parent?.name) {
    data._parent = { name: data.parent.name, id: data.parent_id };
  }

  if (data?.raw_specs) {
    data.item_specs = (data.raw_specs as CatalogItemSpec[])
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      .map((cis) => cis.item_spec)
      .filter(Boolean);
    delete data.raw_specs;
  }

  return { data: data as CatalogItem };
}

async function ensurePassRedeemsCatalogItem(
  siteId: string,
  passCatalogItemId: string,
  reservableCatalogItemId: string
) {
  const supabase = await createClient()
  const { data: existing } = await supabase
    .from('pass_redeemable_items')
    .select('id')
    .eq('pass_catalog_item_id', passCatalogItemId)
    .eq('reservable_catalog_item_id', reservableCatalogItemId)
    .maybeSingle()

  if (existing) return

  await supabase.from('pass_redeemable_items').insert({
    site_id: siteId,
    pass_catalog_item_id: passCatalogItemId,
    reservable_catalog_item_id: reservableCatalogItemId,
    sort_order: 0,
  })
}

function cascadeToVariants(
  supabase: Awaited<ReturnType<typeof createClient>>,
  siteId: string,
  parentId: string,
  updates: { status?: "archived"; availability_mode?: "manual"; availability_status?: "unavailable" }
) {
  return supabase
    .from("catalog_items")
    .update(updates)
    .eq("parent_id", parentId)
    .eq("site_id", siteId)
}

export async function upsertCatalogItem(item: Partial<CatalogItem>) {
  try {
    const supabase = await createClient();
    
    const dbItem: Partial<CatalogItem> & { raw_specs?: unknown } = { ...item };
    for (const key of ["item_specs", "raw_specs", "parent", "_parent", "plan_includes", "pass_redeems"] as const) {
      delete dbItem[key];
    }

    let data, error;
    
    if (dbItem.id) {
      const { data: updateData, error: updateError } = await supabase
        .from("catalog_items")
        .update({
          ...dbItem,
          updated_at: new Date().toISOString(),
        })
        .eq("id", dbItem.id)
        .select()
        .single();
      
      data = updateData;
      error = updateError;
    } else {
      const { data: insertData, error: insertError } = await supabase
        .from("catalog_items")
        .insert({
          is_shop_listed: false,
          is_marketplace_listed: false,
          ...dbItem,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
        
      data = insertData;
      error = insertError;
    }

    if (error) {
      return { error: error.message };
    }

    // Plan-as-calendar: when a recurring plan becomes reservable, link existing passes to it
    if (data?.id && data.site_id && data.is_recurring && data.is_reservation) {
      const { data: planItems } = await supabase
        .from('subscription_plan_items')
        .select('digital_catalog_item_id, digital_catalog_item:catalog_items!digital_catalog_item_id(digital_subtype)')
        .eq('plan_catalog_item_id', data.id)

      for (const pi of planItems || []) {
        const subtype = pi.digital_catalog_item?.digital_subtype
        if (subtype === 'pass' && pi.digital_catalog_item_id) {
          await ensurePassRedeemsCatalogItem(data.site_id, pi.digital_catalog_item_id, data.id)
        }
      }
    }

    if (data?.id && data.site_id) {
      if (data.status === 'archived') {
        await cascadeToVariants(supabase, data.site_id, data.id, { status: 'archived' });
      }

      if (data.availability_mode === 'manual' && data.availability_status === 'unavailable') {
        await cascadeToVariants(supabase, data.site_id, data.id, {
          availability_mode: 'manual',
          availability_status: 'unavailable',
        });
      }
    }

    revalidatePath(`/catalog`);
    revalidatePath(`/pos`);
    if (item.site_id) {
      revalidatePath(`/shop/${item.site_id}`);
      revalidateTag(shopCacheTag(item.site_id), "max");
    }
    if (item.id) revalidateTag(pdpCacheTag(item.id), "max");
    
    return { data: data as CatalogItem };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save item" };
  }
}

export async function updateCatalogAvailability(
  siteId: string, 
  catalogItemId: string, 
  updates: {
    availability_status?: 'available' | 'unavailable' | 'sold_out';
    availability_mode?: 'manual' | 'inventory' | 'always';
    track_inventory?: boolean;
  },
  expectedUpdatedAt?: string
) {
  try {
    const patch = z.object({ availability_mode: z.enum(['manual','inventory','always']).optional(),
      availability_status: z.enum(['available','unavailable','sold_out']).optional(), track_inventory: z.boolean().optional() }).strict().parse(updates);
    const supabase = await requireRowEdit(siteId, catalogItemId);
    
    let write = supabase
      .from("catalog_items")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", catalogItemId)
      .eq("site_id", siteId);
    if (expectedUpdatedAt !== undefined) write = write.eq('status', 'active').eq('updated_at', expectedUpdatedAt);
    const { data, error } = await write.select().single();

    if (error || data?.id !== catalogItemId) return { error: error?.message || 'Item update was not confirmed' };

    let variantsConfirmed = true;
    let variants: CatalogAvailabilityRow[] = [];
    if (patch.availability_status === 'unavailable' || (patch.availability_mode === 'manual' && data.availability_status === 'unavailable')) {
      try {
        const cascade = await cascadeToVariants(supabase, siteId, catalogItemId, {
          availability_mode: 'manual',
          availability_status: 'unavailable',
        }).select('id, site_id, availability_mode, availability_status, updated_at');
        variantsConfirmed = !cascade.error && Array.isArray(cascade.data);
        if (variantsConfirmed) variants = cascade.data;
      } catch {
        variantsConfirmed = false;
      }
    }

    // Invalidate future reads without making Next render the current page again.
    after(() => {
      revalidatePath('/catalog');
      revalidatePath('/pos');
    });
    revalidateTag(shopCacheTag(siteId), "max");
    revalidateTag(pdpCacheTag(catalogItemId), "max");

    if (!variantsConfirmed) return {
      parentSaved: true as const,
      error: 'Parent availability was saved, but variant updates were not confirmed. Refresh the catalog to check.',
    };
    return { data: data as CatalogItem, variants };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Availability could not be updated' };
  }
}

export async function deleteCatalogItem(siteId: string, catalogItemId: string) {
  try {
    const supabase = await createClient();
    
    // Soft delete by archiving
    const { error } = await supabase
      .from("catalog_items")
      .update({ status: 'archived' })
      .eq("id", catalogItemId)
      .eq("site_id", siteId);

    if (error) {
      return { error: error.message };
    }

    // Clean up pass_redeemable_items for this item and its variants
    const { data: children } = await supabase
      .from("catalog_items")
      .select("id")
      .eq("parent_id", catalogItemId)
      .eq("site_id", siteId);

    const idsToRemove = [catalogItemId, ...(children?.map((c: { id: string }) => c.id) || [])];

    await supabase
      .from("pass_redeemable_items")
      .delete()
      .in("reservable_catalog_item_id", idsToRemove);

    // Archive all variants
    await cascadeToVariants(supabase, siteId, catalogItemId, { status: 'archived' });

    revalidatePath(`/catalog`);
    revalidatePath(`/pos`);
    revalidateTag(shopCacheTag(siteId), "max");
    revalidateTag(pdpCacheTag(catalogItemId), "max");
    
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not archive item" };
  }
}

export async function unarchiveCatalogItem(siteId: string, catalogItemId: string) {
  try {
    const supabase = await createClient();
    
    // Restore by setting status to active
    const { error } = await supabase
      .from("catalog_items")
      .update({ status: 'active' })
      .eq("id", catalogItemId)
      .eq("site_id", siteId);

    if (error) {
      return { error: error.message };
    }

    revalidatePath(`/catalog`);
    revalidatePath(`/pos`);
    revalidateTag(shopCacheTag(siteId), "max");
    revalidateTag(pdpCacheTag(catalogItemId), "max");
    
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not restore item" };
  }
}

export async function getSubscriptionPlanItems(planCatalogItemId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subscription_plan_items')
    .select('*, digital_catalog_item:catalog_items!digital_catalog_item_id(id, name, kind, digital_subtype)')
    .eq('plan_catalog_item_id', planCatalogItemId)
  return { data, error: error?.message }
}

export async function addSubscriptionPlanItem(siteId: string, planCatalogItemId: string, digitalCatalogItemId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subscription_plan_items')
    .insert({ site_id: siteId, plan_catalog_item_id: planCatalogItemId, digital_catalog_item_id: digitalCatalogItemId })
    .select()
    .single()
    
  if (!error) {
    // Auto-link: if plan is reservable, make the pass redeemable against the plan itself
    const { data: plan } = await supabase
      .from('catalog_items')
      .select('is_reservation')
      .eq('id', planCatalogItemId)
      .single()
      
    if (plan?.is_reservation) {
      await ensurePassRedeemsCatalogItem(siteId, digitalCatalogItemId, planCatalogItemId)
    }
  }

  return { data, error: error?.message }
}

export async function removeSubscriptionPlanItem(id: string) {
  const supabase = await createClient()
  const { error } = await supabase
    .from('subscription_plan_items')
    .delete()
    .eq('id', id)
  return { error: error?.message }
}

export async function findOrCreateCatalogCategory(site_id: string, name: string) {
  try {
    if (!name || !name.trim()) return { category: null, error: "Name is required" }
    const trimmed = name.trim()

    const supabase = await createClient()
    const { data: existing, error: searchError } = await supabase
      .from("catalog_categories")
      .select("*")
      .eq("site_id", site_id)
      .ilike("name", trimmed)
      .limit(1)
      .single()

    if (existing?.status === "archived") {
      return { category: null, error: "This category is archived. Choose an active category or a different name." }
    }
    if (existing) return { category: existing, error: null }
    if (searchError && searchError.code !== "PGRST116") {
      return { category: null, error: searchError.message }
    }

    const { data: category, error } = await supabase
      .from("catalog_categories")
      .insert({
        site_id,
        name: trimmed
      })
      .select()
      .single()

    return { category, error: error?.message || null }
  } catch (error) {
    return { category: null, error: error instanceof Error ? error.message : "Could not resolve category" }
  }
}

export async function findOrCreateCatalogItem(site_id: string, name: string, defaults?: Record<string, unknown>) {
  try {
    if (!name || !name.trim()) return { item: null, error: "Name is required" }
    const trimmed = name.trim()

    const supabase = await createClient()
    const { data: existing, error: searchError } = await supabase
      .from("catalog_items")
      .select("*")
      .eq("site_id", site_id)
      .ilike("name", trimmed)
      .limit(1)
      .single()

    if (existing) return { item: existing, error: null }
    if (searchError && searchError.code !== "PGRST116") {
      return { item: null, error: searchError.message }
    }

    const kind = defaults?.kind || "product"

    const { data: item, error } = await supabase
      .from("catalog_items")
      .insert({
        site_id,
        name: trimmed,
        kind,
        status: "active",
        is_shop_listed: false,
        is_marketplace_listed: false,
        is_purchasable: true,
        ...defaults
      })
      .select()
      .single()

    return { item, error: error?.message || null }
  } catch (error) {
    return { item: null, error: error instanceof Error ? error.message : "Could not resolve item" }
  }
}

