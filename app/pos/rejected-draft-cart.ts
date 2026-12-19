import type { CatalogItem } from "@/app/types";
import { isStorefrontAvailable } from "@/app/catalog/storefront-availability";
import { isPriceListAllowedForChannel } from "@/app/price-lists/price-list-channels";
import { customerPriceList } from "./customer-pricing";
import type { PosCustomer } from "./customer-search";
import type { CheckoutOutboxPayload, LocalPriceList, PosCartSession } from "./local/types";

/** Rebuild selections, not historical overrides, stock exemptions, receipts or order balances. */
export function rejectedDraftCart(data: CheckoutOutboxPayload, catalog: CatalogItem[], customers: PosCustomer[],
  lists: LocalPriceList[], resolvePrice: (item: CatalogItem, list: string) => number): PosCartSession {
  const { siteId, originLocationId, fulfillment } = data;
  const id = data.leadId || data.localLeadId;
  const customer = customers.find(c => c.id === id && (!c.site_id || c.site_id === siteId));
  const leadValue = id ? { mode: "existing" as const, id, label: customer?.name || customer?.email || id } : null;
  const priceListId = lists.find(list => list.site_id === siteId && list.id === data.priceListId && list.is_active &&
    isPriceListAllowedForChannel(list.channels, "pos"))?.id || customerPriceList(leadValue, customers, lists, siteId);
  const index = new Map(catalog.map(item => [item.id, item]));
  const product = (line: { catalogItemId: string; quantity: number; saleOrderItemId?: string }) => {
    const item = index.get(line.catalogItemId);
    if (!item || item.site_id !== siteId || item.status !== "active" || item.is_pos_available === false ||
      !isStorefrontAvailable(item) || line.saleOrderItemId || !Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error("This cart contains an unavailable item or invalid quantity.");
    }
    const cartPrice = resolvePrice(item, priceListId);
    if (!Number.isFinite(cartPrice) || cartPrice < 0) throw new Error("Unable to calculate item prices.");
    return { ...item, cartPrice, cartQty: line.quantity, priceSource: "automatic" as const };
  };
  return {
    siteId, rejectedDraftId: data.clientMutationId, activeOrderId: "new", updatedAt: new Date().toISOString(),
    existingPaymentTotal: 0, sentLineQuantities: {}, leadValue, priceListId, priceListSource: "automatic",
    fulfillment, originLocationId: originLocationId || "", shippingAddress: data.shippingAddress,
    buyerUserId: data.buyerUserId || null, sellerUserId: data.sellerUserId || data.userId,
    orderNotes: data.notes, promoCode: data.promotionCode || "",
    cart: data.lines.map((line, i) => ({ ...product(line), lineKey: line.clientLineKey || `${line.catalogItemId}:${i}`,
      reservationStart: line.reservationStart, reservationEnd: line.reservationEnd,
      modifiers: line.modifiers?.map(modifier => {
        const { id: catalogItemId, name, currency, cartQty, cartPrice, priceSource } = product(modifier);
        return { groupId: modifier.groupId || "", catalogItemId, name, currency, cartQty, cartPrice, priceSource };
      }),
    })),
  };
}