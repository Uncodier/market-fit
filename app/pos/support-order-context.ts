import { z } from "zod";
import type { PosOutboxRow } from "./local/types";

const id = z.string().uuid();
const orderRef = id.or(z.string().startsWith("local_").max(42).refine(value => id.safeParse(value.slice(6)).success));
const orderNumber = z.string().max(16).regex(/^(?:ORD-\d{1,10}|K-[0-9A-F]{12})$/);
const timestamp = z.string().max(35).datetime({ offset: true });
const count = z.number().int().nonnegative().safe();
const amount = z.number().finite().nonnegative().max(999_999_999);
const quantity = z.number().finite().safe();
const intent = z.enum(["draft", "send", "complete", "pay"]);
const fulfillment = z.enum(["pickup", "ship", "dine_in", "none"]);
const method = z.enum(["cash", "card", "credit_card", "debit_card", "transfer", "on_account", "other"]);
const recovery = z.enum(["rejected", "payment_recorded", "review_required"]);
const PREVIEW_LIMIT = 10;

const checkoutSchema = z.object({
  intent: intent.optional(), fulfillment: fulfillment.optional(),
  registerSessionId: id.optional(), originLocationId: id.optional(),
  recoveryState: recovery.optional(), resultOrderId: id.optional(), resultOrderNumber: orderNumber.optional(),
  recoveryOrderId: id.optional(), resultSaleId: id.optional(), recoverySaleId: id.optional(),
  lineCount: count, lines: z.array(z.object({
    catalogItemId: id.optional(), quantity: quantity.optional(),
  }).strict()).max(PREVIEW_LIMIT),
  paymentCount: count, payments: z.array(z.object({
    receiptId: id.optional(), method: method.optional(), amount: amount.optional(),
  }).strict()).max(PREVIEW_LIMIT),
  queuedPaymentTotal: z.number().nonnegative().safe().optional(), legacyPaymentMethod: method.optional(),
}).strict();

export const supportOrderContextSchema = z.object({
  outboxId: id.optional(), queuedAt: timestamp.optional(), updatedAt: timestamp.optional(),
  existingOrderId: orderRef.optional(), checkout: checkoutSchema.optional(),
}).strict();
export type SupportOrderContext = z.infer<typeof supportOrderContextSchema>;

/** Background reports may identify a queue entry, never include item or payment previews. */
export const syncQueueContextSchema = supportOrderContextSchema.omit({ checkout: true }).extend({
  intent: intent.optional(), registerSessionId: id.optional(), originLocationId: id.optional(),
  lineCount: count.optional(),
}).strict();

export function buildSyncQueueContext(row: PosOutboxRow) {
  const { payload } = row;
  const checkout = payload.kind === "checkout" ? payload.data : undefined;
  return {
    outboxId: allowed(id, row.id), queuedAt: allowed(timestamp, row.createdAt), updatedAt: allowed(timestamp, row.updatedAt),
    existingOrderId: allowed(orderRef, payload.kind === "update_order_notes" ? payload.data.orderId : checkout?.existingOrderId),
    intent: allowed(intent, checkout?.intent), registerSessionId: allowed(id, checkout?.registerSessionId),
    originLocationId: allowed(id, checkout?.originLocationId),
    lineCount: Array.isArray(checkout?.lines) ? checkout.lines.length : undefined,
  };
}

/** Worker bookkeeping is not a new incident. Preserve the time and count in the
 * email, but don't invalidate its acknowledgement on a routine status check. */
export function supportEvidence(context?: SupportOrderContext) {
  return context && { ...context, updatedAt: undefined };
}

/** A malformed/legacy field should not prevent reporting the rest of a failed order. */
function allowed<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  if (value == null) return undefined;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Project only the selected, permission-checked row. Never serialize its payload or version snapshot. */
export function buildSupportOrderContext(row: PosOutboxRow): SupportOrderContext | undefined {
  const payload = row.payload;
  if (payload.kind !== row.kind || (payload.kind !== "checkout" && payload.kind !== "update_order_notes")) return;
  const context = {
    outboxId: allowed(id, row.id), queuedAt: allowed(timestamp, row.createdAt), updatedAt: allowed(timestamp, row.updatedAt),
    existingOrderId: allowed(orderRef, payload.kind === "checkout" ? payload.data.existingOrderId : payload.data.orderId),
  };
  if (payload.kind !== "checkout") return context;

  const data = payload.data;
  const lines = Array.isArray(data.lines) ? data.lines : [];
  const payments = Array.isArray(data.payments) ? data.payments : [];
  const totalCents = payments.reduce((sum, p) => {
    const value = allowed(amount, p?.amount);
    return value === undefined ? NaN : sum + Math.round(value * 100);
  }, 0);
  return { ...context, checkout: {
    intent: allowed(intent, data.intent), fulfillment: allowed(fulfillment, data.fulfillment),
    registerSessionId: allowed(id, data.registerSessionId), originLocationId: allowed(id, data.originLocationId),
    recoveryState: allowed(recovery, row.recoveryState), resultOrderId: allowed(id, row.resultOrderId),
    resultOrderNumber: allowed(orderNumber, row.resultOrderNumber), recoveryOrderId: allowed(id, row.recoveryOrderId),
    resultSaleId: allowed(id, row.resultSaleId), recoverySaleId: allowed(id, row.recoverySaleId),
    lineCount: lines.length, lines: lines.slice(0, PREVIEW_LIMIT).map(line => ({
      catalogItemId: allowed(id, line?.catalogItemId), quantity: allowed(quantity, line?.quantity),
    })),
    paymentCount: payments.length, payments: payments.slice(0, PREVIEW_LIMIT).map(payment => ({
      receiptId: allowed(id, payment?.paymentId), method: allowed(method, payment?.method), amount: allowed(amount, payment?.amount),
    })),
    queuedPaymentTotal: Number.isSafeInteger(totalCents) ? totalCents / 100 : undefined,
    legacyPaymentMethod: payments.length ? undefined : allowed(method, data.paymentMethod),
  } };
}