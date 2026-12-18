import { confirmedRejectedPayment, paymentConsentKey, replacementCandidate } from "@/app/pos/replacement-payment";
import type { PosCheckoutRecovery } from "@/app/pos/checkout-recovery-types";
import type { PosOrderSnapshot } from "@/app/pos/order-snapshot";
import type { PosOutboxRow } from "@/app/pos/local/types";

const data = { siteId: "site", source: "pos" as const, userId: "cashier", fulfillment: "pickup" as const,
  clientMutationId: "original", existingOrderId: "ticket", lines: [{ catalogItemId: "tea", quantity: 1 }] };
const row: PosOutboxRow = { id: "queued", siteId: data.siteId, kind: "checkout", payload: { kind: "checkout", data },
  clientMutationId: data.clientMutationId, status: "failed", attempts: 1, createdAt: "today", updatedAt: "today", recoveryState: "rejected" };
const order = { id: "ticket", site_id: "site", status: "completed", sale_order_items: [{ id: "tea-line", catalog_item_id: "tea",
  name: "Tea", quantity: 1, unit_price: 7, status: "completed", metadata: null, parent_sale_order_item_id: null }],
  total: 7, sales: { status: "pending", amount: 7, amount_due: 4, payments: [{ amount: 3 }] } } as unknown as PosOrderSnapshot;
const snapshot = { row, order, error: null };
const rejection = { state: "rejected" as const, message: "Rejected before writes", orderId: "ticket" };

it("can check an unresolved ticket, but only a matching rejection and a still-unpaid snapshot qualify", () => {
  const unresolved = { ...snapshot, row: { ...row, recoveryState: undefined } };
  expect(replacementCandidate(unresolved)).not.toBeNull();
  expect(confirmedRejectedPayment(unresolved, rejection)).toBe(false);
  expect(confirmedRejectedPayment(snapshot, rejection)).toBe(true);
  expect(confirmedRejectedPayment({ ...snapshot, order: { ...order, sales: { ...order.sales!, amount_due: 0 } } }, rejection)).toBe(false);
});

it.each<Partial<PosCheckoutRecovery>>([
  { state: "processing" }, { state: "not_found" }, { state: "review_required" }, { state: "completed" }, { state: "payment_recorded" },
  { orderId: "other-ticket" }, { orderId: null }, { saleId: "unexpected" }, { result: { success: true, saleId: "sale", orderId: "ticket" } },
])("never opens a replacement from ambiguous or conflicting evidence %p", details => {
  expect(confirmedRejectedPayment(snapshot, { ...rejection, ...details })).toBe(false);
});

it.each<Partial<PosOutboxRow>>([
  { status: "pending" }, { status: "syncing" }, { status: "synced" }, { recoveryState: "payment_recorded" },
  { resultSaleId: "sale" }, { recoverySaleId: "sale" }, { recoveryOrderId: "other" }, { clientMutationId: "changed" },
  { payload: { kind: "checkout", data: { ...data, existingOrderId: undefined } } },
])("refuses new drafts, non-failed rows and local identity/evidence conflicts %p", change => {
  expect(replacementCandidate({ ...snapshot, row: { ...row, ...change } })).toBeNull();
});

it("binds consent to the original queue payload and reviewed financial snapshot, not the cached rejection flag", () => {
  const key = paymentConsentKey(replacementCandidate(snapshot));
  expect(key).not.toBeNull();
  expect(paymentConsentKey(replacementCandidate({ ...snapshot, row: { ...row, recoveryState: "review_required" } }))).toEqual(key);
  expect(paymentConsentKey(replacementCandidate({ ...snapshot, row: { ...row, payload: { kind: "checkout", data: { ...data, lines: [] } } } }))).not.toEqual(key);
  expect(paymentConsentKey(replacementCandidate({ ...snapshot, order: { ...order, sales: { ...order.sales!, amount_due: 2 } } }))).not.toEqual(key);
});