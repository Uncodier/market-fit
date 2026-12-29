import type { CatalogItem } from "@/app/types"
import { formatCurrency } from "@/app/lib/formatters"

type Translate = (key: string) => string

export function availabilityStatus(item: Partial<CatalogItem>, t: Translate) {
  if (item.status === "archived") return { status: "archived", label: t("catalog.status.archived") || "Archived" }
  if (!item.availability_mode || item.availability_mode === "always") {
    return { status: "always", label: t("catalog.status.always") || "Always Available" }
  }
  if (item.availability_mode === "inventory") return { status: "active", label: t("catalog.status.inventory") || "Inventory" }
  const labels = {
    available: t("catalog.status.available") || "Available",
    sold_out: t("catalog.status.soldOut") || "Sold Out",
    unavailable: t("catalog.status.unavailable") || "Unavailable",
  }
  const status = item.availability_status || "available"
  return { status, label: labels[status] || status }
}

export function catalogPriceLabel(item: Partial<CatalogItem>, t: Translate) {
  const currency = item.currency || "USD"
  if (item.is_dynamic_price) {
    const min = item.metadata?.dynamic_pricing?.min_price ?? item.lowest_sale_price
    return min == null
      ? t("catalog.dynamicPricing.quote") || "Quote"
      : `${t("catalog.dynamicPricing.from") || "From"} ${formatCurrency(Number(min), currency)}`
  }
  return item.target_sale_price == null ? "—" : formatCurrency(item.target_sale_price, currency)
}