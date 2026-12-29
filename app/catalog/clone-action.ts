"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getCurrentUserSiteRole } from "@/lib/auth/api-site-access"
import { userCanOnSite } from "@/lib/permissions/site-access"
import type { CatalogItem } from "@/app/types"
import { catalogImportRowSchema } from "./import-schema"

const inputSchema = z.object({
  siteId: z.string().uuid(),
  itemId: z.string().uuid(),
  name: catalogImportRowSchema.shape.item.shape.name,
}).strict()

// Copy saved settings only. A variant becomes a standalone item; its family,
// stock, history and linked records belong to the original identity.
export async function cloneCatalogItem(input: z.infer<typeof inputSchema>) {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return { error: "Invalid item or name" }
  const { siteId, itemId, name } = parsed.data
  try {
    const client = await createClient()
    if (client._isDemo) return { error: "Demo data is read-only" }
    const { data: { user }, error } = await client.auth.getUser()
    if (error || !user || user.is_anonymous || !await getCurrentUserSiteRole(client, siteId) ||
      !await userCanOnSite(client, siteId, "select") || !await userCanOnSite(client, siteId, "insert")) {
      return { error: "You cannot clone items in this workspace" }
    }
    const source = await client.from("catalog_items")
      .select("site_id,category_id,kind,digital_subtype,description,image_url,cost,lowest_sale_price,target_sale_price,currency,track_inventory,availability_mode,availability_status,is_recurring,is_reservation,is_dynamic_price,pass_uses,pass_validity_days,redeem_assignment_mode,metadata")
      .eq("site_id", siteId).eq("id", itemId).single()
    if (source.error || !source.data || source.data.site_id !== siteId) return { error: "Source item not found" }
    const item: CatalogItem = source.data
    const metadata = item.metadata || {}
    let categoryId = null
    if (item.category_id) {
      const category = await client.from("catalog_categories").select("id").eq("site_id", siteId)
        .eq("id", item.category_id).eq("status", "active").maybeSingle()
      if (category.error) return { error: "Could not verify the item category" }
      categoryId = category.data?.id ?? null
    }
    const result = await client.from("catalog_items").insert({
      site_id: siteId, name, category_id: categoryId, kind: item.kind, digital_subtype: item.digital_subtype,
      description: item.description, image_url: item.image_url, cost: item.cost, currency: item.currency,
      target_sale_price: item.target_sale_price, lowest_sale_price: item.lowest_sale_price,
      track_inventory: item.track_inventory, availability_mode: item.availability_mode, availability_status: item.availability_status,
      is_recurring: item.is_recurring, is_reservation: item.is_reservation, is_dynamic_price: item.is_dynamic_price,
      pass_uses: item.pass_uses, pass_validity_days: item.pass_validity_days, redeem_assignment_mode: item.redeem_assignment_mode,
      status: "active", is_pos_available: false, is_shop_listed: false, is_marketplace_listed: false, is_purchasable: true,
      metadata: {
        attributes: metadata.attributes, specs: metadata.specs, gallery: metadata.gallery, videos: metadata.videos,
        hashtags: metadata.hashtags, delivery_options: metadata.delivery_options, payment_options: metadata.payment_options,
        pickup_location_ids: metadata.pickup_location_ids, shipping_cost: metadata.shipping_cost,
        shipping_cost_mode: metadata.shipping_cost_mode, dynamic_pricing: metadata.dynamic_pricing,
        contract_required: metadata.contract_required, show_available_inventory: metadata.show_available_inventory,
        show_buyers: metadata.show_buyers,
      },
    }).select("id").single()
    if (result.error || !result.data?.id) return { error: "Could not clone item" }
    revalidatePath("/catalog")
    return { id: result.data.id as string }
  } catch {
    return { error: "Could not confirm the copy. Check the catalog before retrying." }
  }
}