import type { CatalogItem } from "@/app/types"
import { isStorefrontAvailable, listedOn, type StorefrontChannel } from "./storefront-availability"

/** Match the saved visibility rules in getPdpCatalogItem, including inherited listings. */
export function publicItemPath(item: CatalogItem, channel?: StorefrontChannel) {
  if (item.status !== "active" || !isStorefrontAvailable(item)) return null
  const parent = item.parent_id ? item.parent : undefined
  if (item.parent_id && (!parent || parent.site_id !== item.site_id || parent.status !== "active" || !isStorefrontAvailable(parent))) return null
  const id = encodeURIComponent(item.id)
  if (channel !== "shop" && listedOn("marketplace", item, parent)) return `/marketplace/${id}`
  if (channel !== "marketplace" && listedOn("shop", item, parent)) return `/shop/${encodeURIComponent(item.site_id)}/${id}`
  return null
}