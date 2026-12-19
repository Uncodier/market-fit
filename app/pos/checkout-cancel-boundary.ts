import "server-only";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { bumpCacheEpoch } from "@/lib/redis/json-cache";
import { POS_ORDER_READ_SELECT, normalizePosOrderLead, type PosOrderSnapshot } from "./order-snapshot";
import { posOrderMatchesVersion } from "./order-version";
import { createServiceClient } from "@/lib/supabase/server";
import { requirePosSiteAccess } from "./actions/site-access";
import type { PosCheckoutRecovery } from "./checkout-recovery-types";
import { posCheckoutFingerprint } from "./checkout-attempt-server";
import { cancelOriginalCheckoutSchema, cancelReceiptsSchema, cancellationRecoverySchema, checkoutLineEvidence } from "./checkout-cancel-evidence";

const schema = z.object({
  siteId: z.string().uuid(),
  clientMutationId: z.string().min(1).max(128),
  reason: z.string().min(1).max(500).refine(value => value.trim().length > 0),
  cancelOrder: z.literal(true).optional(),
  originalCheckout: cancelOriginalCheckoutSchema.optional(),
  receipts: cancelReceiptsSchema.optional(),
}).strict().refine(p => !p.originalCheckout || (!p.receipts && p.originalCheckout.siteId === p.siteId &&
  p.originalCheckout.clientMutationId === p.clientMutationId));

const messages = {
  rejected: "Operation cancelled. This checkout attempt is blocked. No order was deleted and no payment was refunded. Verify any money already received before starting a new attempt.",
  completed: "Checkout already completed. Its original result was recovered, not cancelled. Do not collect again.",
  payment_recorded: "Payment recorded. Do not collect again. Ask a manager to verify checkout finalization before closing the register.",
  processing: "Checkout is still in progress. Wait and check payment status again. Do not collect again.",
  not_found: "No checkout record was found and this attempt could not be blocked. Keep it for a manager to reconcile. Do not collect again.",
  review_required: "Checkout could not be safely cancelled. Review the order and register receipts with a manager. Do not collect again.",
};
type CancelResult =
  | { status: 200; body: { data: PosCheckoutRecovery; error?: never } }
  | { status: 400 | 401 | 403 | 500; body: { data?: never; error: string } };

/** The actor is session-derived; the RPC reauthorizes and serializes cancellation. */
export async function cancelPosCheckout(input: unknown): Promise<CancelResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { status: 400, body: { error: "Invalid checkout cancellation request." } };
  try {
    const access = await requirePosSiteAccess(parsed.data.siteId);
    if (access.error || !access.user || !["owner", "admin", "collaborator"].includes(access.role)) {
      return { status: access.error === "Not authenticated" ? 401 : 403,
        body: { error: "Forbidden checkout cancellation." } };
    }
    const original = parsed.data.originalCheckout;
    if (original && original.userId !== access.user.id) return { status: 403, body: { error: "Forbidden checkout cancellation." } };
    const { cancelOrder, siteId } = parsed.data;
    let updatedAt: string | null = null;
    if (cancelOrder) {
      if (!original) return { status: 400, body: { error: "Original checkout required for order cancellation." } };
      if (original.existingOrderId) {
        const read = await access.supabase.from("sale_orders").select(POS_ORDER_READ_SELECT)
          .eq("site_id", siteId).eq("id", original.existingOrderId).single();
        if (read.error || !read.data) return { status: 403, body: { error: "Forbidden checkout cancellation." } };
        const order = normalizePosOrderLead(read.data as PosOrderSnapshot);
        if (order.id !== original.existingOrderId || order.site_id !== siteId) {
          return { status: 403, body: { error: "Forbidden checkout cancellation." } };
        }
        // A changed order may still have a completed payment to recover, but
        // never supply the version needed to cancel a live order in that case.
        if (original.expectedOrderVersion && posOrderMatchesVersion(order, original.expectedOrderVersion)) {
          updatedAt = order.updated_at ?? null;
        }
      }
    }
    const client = await createServiceClient(true, { access: "workspace" });
    const evidence = original ?? parsed.data.receipts;
    const atomic = !!(original?.existingOrderId && original.expectedOrderVersion && original.payments?.length);
    const reviewed = original && (cancelOrder || atomic || !original.payments?.length) ? original : null;
    const rpc = cancelOrder ? "pos_cancel_order_and_payment" : reviewed ? "pos_checkout_cancel_reviewed" : "pos_checkout_cancel_outcome";
    const { data, error } = await client.rpc(rpc, {
      ...(cancelOrder && { p_expected_updated_at: updatedAt }),
      p_site_id: parsed.data.siteId, p_mutation_id: parsed.data.clientMutationId,
      p_actor_id: access.user.id, p_reason: parsed.data.reason,
      p_order_id: evidence?.existingOrderId ?? null, p_fingerprint: original ? posCheckoutFingerprint(original) : null,
      p_location_id: original?.originLocationId ?? null, p_register_id: evidence?.registerSessionId ?? null,
      p_payments: evidence?.payments ?? [],
      // Only this subset goes through pos_checkout_commit_order. Neither the
      // client nor the absence of receipts can assert a rollback.
      p_atomic_payment: atomic,
      ...(reviewed && { p_lines: checkoutLineEvidence(reviewed.lines) }),
    });
    if (error?.code === "42501") return { status: 403, body: { error: "Forbidden checkout cancellation." } };
    if (error) throw new Error("Cancellation unavailable");
    if (data?.state === "identity_conflict") {
      return { status: 403, body: { error: "Forbidden checkout cancellation." } };
    }
    const state = z.enum(["completed", "rejected", "processing", "payment_recorded", "not_found", "review_required"]).parse(data?.state);
    const outcome = cancellationRecoverySchema.parse({ ...data, message: data.orderCancelled === true
      ? "Order and payment attempt cancelled. No payment was refunded." : messages[state] });
    if (state === "rejected" && outcome.orderCancelled !== cancelOrder) throw new Error("Cancellation scope mismatch");
    if (evidence?.existingOrderId && ["completed", "payment_recorded", "rejected"].includes(state) &&
      outcome.orderId !== evidence.existingOrderId) throw new Error("Mismatched checkout order");
    if (outcome.orderCancelled && outcome.orderId) {
      try {
        await bumpCacheEpoch("order-data", siteId);
        revalidatePath("/orders");
        revalidatePath(`/orders/${outcome.orderId}`);
        revalidatePath("/sales");
      } catch { /* Cache refresh cannot invalidate a committed cancellation. */ }
    }
    return { status: 200, body: { data: outcome } };
  } catch {
    // A lost RPC response is ambiguous: never claim cancellation failed to commit.
    return { status: 500, body: {
      error: "Unable to confirm checkout cancellation. Keep the original attempt and retry cancellation or check payment status.",
    } };
  }
}