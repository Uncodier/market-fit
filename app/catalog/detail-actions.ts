"use server"

import { revalidatePath, updateTag } from "next/cache"
import { MARKETPLACE_CACHE_TAG } from "@/app/marketplace/load-marketplace-home"
import { z } from "zod"
import { requireRowEdit } from "@/lib/permissions/require-row-edit"
import { shopCacheTag } from "@/app/shop/[siteSlug]/shop-catalog-shared"
import { pdpCacheTag } from "@/app/commerce/pdp-actions"
import { catalogImportRowSchema } from "./import-schema"

// Inline edits must not submit another tab's draft or trigger a lifecycle change.
const fields = catalogImportRowSchema.shape.item.shape
const patchSchema = z.object({
  name: fields.name,
  sku: fields.sku.nullable(),
  description: fields.description.nullable(),
  category_id: z.string().uuid().nullable(),
  is_marketplace_listed: z.boolean(),
  is_shop_listed: z.boolean(),
  is_pos_available: z.boolean(),
  image_url: z.string().max(1_000_000).regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/).nullable(),
  kind: z.enum(["product", "service", "digital_asset"]),
  digital_subtype: z.enum(["file", "course", "pass", "license", "ticket"]).nullable(),
  currency: fields.currency,
  cost: fields.cost.nullable(),
  target_sale_price: fields.target_sale_price.nullable(),
}).partial().strict().refine(patch => Object.values(patch).some(value => value !== undefined))

export type CatalogDetailPatch = z.infer<typeof patchSchema>

export async function updateCatalogDetail(siteId: string, id: string, input: CatalogDetailPatch) {
  try {
    const patch = patchSchema.parse(input)
    const client = await requireRowEdit(siteId, id)
    if (patch.category_id) {
      const category = await client.from("catalog_categories").select("id")
        .eq("site_id", siteId).eq("id", patch.category_id).eq("status", "active").single()
      if (category.error || !category.data) return { error: "Category not available" }
    }
    if (patch.kind && patch.kind !== "digital_asset") patch.digital_subtype = null
    let query = client.from("catalog_items").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("site_id", siteId).eq("id", id)
    if (patch.digital_subtype && !patch.kind) query = query.eq("kind", "digital_asset")
    const { data, error } = await query.select("id, updated_at").single()
    if (error || data?.id !== id) return { error: "Could not update item" }
    revalidatePath("/catalog")
    revalidatePath("/pos")
    updateTag(shopCacheTag(siteId))
    updateTag(pdpCacheTag(id))
    if (patch.is_marketplace_listed !== undefined) updateTag(MARKETPLACE_CACHE_TAG)
    return { data: { ...patch, updated_at: data.updated_at as string } }
  } catch {
    return { error: "Could not update item" }
  }
}