import "server-only";

import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { requirePosSiteAccess } from "./actions/site-access";
import type { PosCheckoutRecovery } from "./checkout-recovery-types";
import { posCheckoutFingerprint } from "./checkout-attempt-server";
import { cancelOriginalCheckoutSchema, cancelReceiptsSchema, cancellationRecoverySchema } from "./checkout-cancel-evidence";

const schema = z.object({
  siteId: z.string().uuid(),
  clientMutationId: z.string().min(1).max(128),
  reason: z.string().min(1).max(500).refine(value => value.trim().length > 0),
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
    const client = await createServiceClient(true, { access: "workspace" });
    const evidence = original ?? parsed.data.receipts;
    const { data, error } = await client.rpc("pos_checkout_cancel_outcome", {
      p_site_id: parsed.data.siteId, p_mutation_id: parsed.data.clientMutationId,
      p_actor_id: access.user.id, p_reason: parsed.data.reason,
      p_order_id: evidence?.existingOrderId ?? null, p_fingerprint: original ? posCheckoutFingerprint(original) : null,
      p_location_id: original?.originLocationId ?? null, p_register_id: evidence?.registerSessionId ?? null,
      p_payments: evidence?.payments ?? [],
      // Only this subset goes through pos_checkout_commit_order. Neither the
      // client nor the absence of receipts can assert a rollback.
      p_atomic_payment: !!(original?.existingOrderId && original.expectedOrderVersion && original.payments?.length),
    });
    if (error?.code === "42501") return { status: 403, body: { error: "Forbidden checkout cancellation." } };
    if (error) throw new Error("Cancellation unavailable");
    if (data?.state === "identity_conflict") {
      return { status: 403, body: { error: "Forbidden checkout cancellation." } };
    }
    const state = z.enum(["completed", "rejected", "processing", "payment_recorded", "not_found", "review_required"]).parse(data?.state);
    const outcome = cancellationRecoverySchema.parse({ ...data, message: messages[state] });
    if (evidence?.existingOrderId && ["completed", "payment_recorded", "rejected"].includes(state) &&
      outcome.orderId !== evidence.existingOrderId) throw new Error("Mismatched checkout order");
    return { status: 200, body: { data: outcome } };
  } catch {
    // A lost RPC response is ambiguous: never claim cancellation failed to commit.
    return { status: 500, body: {
      error: "Unable to confirm checkout cancellation. Keep the original attempt and retry cancellation or check payment status.",
    } };
  }
}