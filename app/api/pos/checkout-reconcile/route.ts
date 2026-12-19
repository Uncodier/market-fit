import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/http/is-same-origin-request";
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from "@/lib/http/read-limited-request-body";
import { requirePosSiteAccess } from "@/app/pos/actions/site-access";
import { posCheckoutFingerprint } from "@/app/pos/checkout-attempt-server";
import { cancelOriginalCheckoutSchema, cancellationRecoverySchema, checkoutLineEvidence } from "@/app/pos/checkout-cancel-evidence";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const unavailable = (status: number) => NextResponse.json({ error: "Checkout reconciliation unavailable." }, { status, headers });
const messages = {
  completed: "Checkout restored without another payment.",
  rejected: "Original attempt closed. Verify money received and the current balance before taking payment.",
  processing: "Checkout is still processing. Do not collect again.",
  not_found: "Original checkout not yet admitted.",
  review_required: "Review the original order and receipts. Do not collect again.",
  payment_recorded: "Payment recorded. Do not collect again.",
};

/** Unlike the status read, this endpoint may repair the original attempt. It cannot cancel an order. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return unavailable(403);
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return unavailable(415);
  let input: unknown;
  try { input = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 1024 * 1024))); }
  catch (error) { return unavailable(error instanceof RequestBodyTooLargeError ? 413 : 400); }
  const original = cancelOriginalCheckoutSchema.safeParse(input);
  if (!original.success) return unavailable(400);
  const p = original.data;
  try {
    const access = await requirePosSiteAccess(p.siteId);
    if (!access.user || access.user.id !== p.userId || !["owner", "admin", "collaborator"].includes(access.role)) {
      return unavailable(access.error === "Not authenticated" ? 401 : 403);
    }
    const client = await createServiceClient(true, { access: "workspace" });
    const { data, error } = await client.rpc("pos_reconcile_checkout", {
      p_site_id: p.siteId, p_actor_id: access.user.id, p_mutation_id: p.clientMutationId,
      p_order_id: p.existingOrderId ?? null, p_fingerprint: posCheckoutFingerprint(p),
      p_register_id: p.registerSessionId ?? null, p_location_id: p.originLocationId ?? null,
      p_payments: p.payments ?? [], p_intent: p.intent, p_lines: checkoutLineEvidence(p.lines),
      p_atomic_payment: !!(p.existingOrderId && p.expectedOrderVersion && p.payments?.length),
    });
    if (error || !data) return unavailable(error?.code === "42501" ? 403 : 500);
    const outcome = cancellationRecoverySchema.parse({ ...data, message: messages[data.state as keyof typeof messages] });
    if (outcome.state === "rejected" && !outcome.orderId || p.existingOrderId &&
      ["completed", "payment_recorded", "rejected"].includes(outcome.state) && outcome.orderId !== p.existingOrderId) return unavailable(500);
    return NextResponse.json({ data: outcome }, { headers });
  } catch { return unavailable(500); }
}