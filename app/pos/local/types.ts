import type { CheckoutCartParams } from "@/app/commerce/checkout";
import type { RelationSelectValue } from "@/app/components/ui/relation-select";
import type { PosCartItem } from "@/app/pos/components/CartPanel";
import type { CheckoutFulfillmentMethod } from "@/app/commerce/delivery-options";
import type { PosShippingAddress } from "@/app/pos/shipping-address";
import type { SentLineQuantities } from "@/app/pos/send-delta";
import type { PosInventorySnapshot } from "@/app/pos/inventory-availability";

export type OutboxStatus = "pending" | "syncing" | "failed" | "synced";

export type OutboxKind =
  | "checkout"
  | "check_in"
  | "create_lead"
  | "update_order_notes";

export type CheckoutOutboxPayload = Omit<CheckoutCartParams, "clientMutationId"> & {
  clientMutationId: string;
  /** Local temp lead id when created offline */
  localLeadId?: string | null;
};

export type CheckInOutboxPayload = {
  siteId: string;
  code: string;
  clientMutationId: string;
};

export type CreateLeadOutboxPayload = {
  siteId: string;
  localLeadId: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  clientMutationId: string;
};

export type UpdateOrderNotesOutboxPayload = {
  siteId: string;
  orderId: string;
  notes: string;
  clientMutationId: string;
};

export type OutboxPayload =
  | { kind: "checkout"; data: CheckoutOutboxPayload }
  | { kind: "check_in"; data: CheckInOutboxPayload }
  | { kind: "create_lead"; data: CreateLeadOutboxPayload }
  | { kind: "update_order_notes"; data: UpdateOrderNotesOutboxPayload };

export type PosOutboxRow = {
  id: string;
  siteId: string;
  kind: OutboxKind;
  clientMutationId: string;
  payload: OutboxPayload;
  status: OutboxStatus;
  attempts: number;
  /** Durable cooldown for automatic recovery; not evidence of payment outcome. */
  checkoutRetryAfter?: number;
  checkoutRecoveryChecks?: number;
  lastError?: string | null;
  /** Acknowledges this diagnostic only; never changes queue or payment state. */
  supportReport?: { error: string | null; recoveryState: PosOutboxRow["recoveryState"] | null };
  /** Local acknowledgement is independent of provider delivery. */
  clearedAlert?: { error: string | null; recoveryState: PosOutboxRow["recoveryState"] | null };
  /** The last server observation is more specific than the conservative replay guard. */
  checkoutObservation?: "processing" | "not_found" | "review_required";
  /** Local cart identity only; never sent to checkout as authorization. */
  checkoutCartSessionId?: string;
  /** Picker-only preview; never payment evidence or a checkout input. */
  pickerAmountDueAfterPayment?: number;
  recoveryState?: import("../checkout-recovery-types").PosCheckoutRecoveryState;
  recoveryOrderId?: string | null;
  orderCancelled?: true;
  recoverySaleId?: string | null;
  recoveryMessage?: string | null;
  resultSaleId?: string | null;
  resultOrderId?: string | null;
  resultOrderNumber?: string | null;
  resultKitchenDelta?: import("@/lib/printer/core/types").KitchenDelta | null;
  resultFulfillment?: string | null;
  inventoryReviewRequired?: boolean;
  resultLeadId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PosCartSession = {
  siteId: string;
  /** Recovered new cart only; never derive its replacement identity from the current tab. */
  rejectedDraftId?: string;
  cart: PosCartItem[];
  sentLineQuantities: SentLineQuantities;
  existingPaymentTotal?: number;
  leadValue: RelationSelectValue | string | null;
  fulfillment: CheckoutFulfillmentMethod;
  originLocationId: string;
  priceListId: string;
  priceListSource?: "automatic" | "manual" | "restored";
  promoCode: string;
  /** UI snapshot only; checkout verifies the original discount on the server. */
  recordedOrderPromo?: import("./resolve-promo-local").LocalPromoMatch | null;
  recordedPromoFingerprint?: string | null;
  activeOrderId: string;
  expectedOrderVersion?: string;
  /** Keep prior receipts and subsequent cart edits in the original order currency. */
  orderCurrency?: string;
  buyerUserId: string | null;
  sellerUserId?: string | null;
  sellerName?: string | null;
  orderNotes?: string;
  shippingAddress?: PosShippingAddress;
  updatedAt: string;
};

export type PosMeta = {
  siteId: string;
  lastPulledAt: string | null;
  lastCatalogRevision?: string | null;
  schemaVersion: number;
  /** host catalog_item_id → modifier groups with options (from last POS pull). */
  modifierGroupsByHostId?: Record<string, import("@/app/catalog/modifier-types").ModifierGroupWithItems[]>;
  /** Missing on snapshots persisted before inventory availability was supported. */
  inventorySnapshot?: PosInventorySnapshot | null;
};

export type LocalPriceList = {
  id: string;
  site_id: string;
  name: string;
  currency?: string | null;
  is_active: boolean;
  is_default?: boolean;
  channels?: string[] | null;
};

export type LocalPriceListItem = {
  id: string;
  price_list_id: string;
  catalog_item_id: string;
  unit_price: number;
};

export type LocalPromotion = {
  id: string;
  site_id: string;
  name: string;
  code: string | null;
  status: string;
  discount_type: string;
  discount_value: number;
  bogo_buy_qty?: number | null;
  bogo_get_qty?: number | null;
  applies_to: string;
  min_order_amount?: number | null;
  usage_limit?: number | null;
  usage_count?: number | null;
  usage_limit_per_user?: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  active_weekdays?: number[] | null;
  required_items_mode?: string | null;
  channels?: string[] | null;
  location_ids?: string[] | null;
  catalog_item_ids?: string[];
  category_ids?: string[];
  required_items?: { catalog_item_id: string; min_quantity: number }[];
  required_categories?: { catalog_category_id: string; min_quantity: number }[];
  image_url?: string | null;
  show_on_shop?: boolean;
  show_on_marketplace?: boolean;
};

type CachedSale = {
  status?: string | null; amount?: number | null; amount_due?: number | null;
  payments?: Array<{ payment_id?: string; amount?: number | null }> | null;
};

export type LocalPendingOrder = {
  id: string;
  site_id: string;
  status: string;
  created_at: string;
  lead_id?: string | null;
  price_list_id?: string | null;
  amount_due?: number | null;
  total?: number | null;
  leads?: { id: string; name?: string | null; email?: string | null } | null;
  payment_status?: string | null;
  raw: Record<string, unknown> & {
    id?: string; status?: string; created_at?: string; amount_due?: number | null;
    client_mutation_id?: string; pending_sync?: boolean; sales?: CachedSale | CachedSale[] | null;
  };
};

export type LocalReservationSlots = {
  id: string; // `${catalogItemId}:${startDate}:${endDate}`
  catalogItemId: string;
  startDate: string;
  endDate: string;
  slots: { start: string; end: string; available: number; timezone?: string }[];
  expiresAt: string;
};

export type IdMapRow = {
  localId: string;
  serverId: string;
  kind: "lead" | "order" | "sale";
  siteId: string;
};
