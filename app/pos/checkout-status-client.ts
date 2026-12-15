import type { PosCheckoutRecovery } from "./checkout-recovery-types";
import { isTransientHttpStatus, parseRetryAfter, retryTransient } from "@/lib/http/transient-retry";

type StatusResponse = { data: PosCheckoutRecovery; error?: never } | { data?: never; error: string };
const TIMEOUT_MS = 8_000;
const unavailable = "Unable to verify payment status. Keep the original operation and try again.";

class StatusReadError extends Error {
  constructor(readonly status: number, readonly retryAfter = 0) { super(unavailable); }
}

function isRecovery(value: unknown): value is PosCheckoutRecovery {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<PosCheckoutRecovery>;
  if (!data.state || !["completed", "not_found", "processing", "rejected", "payment_recorded", "review_required"].includes(data.state) ||
    typeof data.message !== "string") return false;
  return data.state !== "completed" || (data.result?.success === true &&
    typeof data.result.orderId === "string" && !!data.result.orderId &&
    typeof data.result.saleId === "string" && !!data.result.saleId);
}

/** Only the status read is abortable; never abort or replay the checkout mutation. */
export async function fetchPosCheckoutStatus(input: unknown): Promise<StatusResponse> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<StatusResponse>((resolve) => {
    timer = setTimeout(() => {
      // Settle even if a browser/network adapter fails to reject on abort.
      resolve({ error: "Payment status check timed out. Keep the original operation and try again." });
      controller.abort();
    }, TIMEOUT_MS);
  });
  const read = async (): Promise<StatusResponse> => {
    const body = JSON.stringify(input);
    const payload: unknown = await retryTransient(async () => {
      const response = await fetch("/api/pos/checkout-status", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
      }).catch(() => { throw new StatusReadError(503); });
      if (!response.ok) {
        const retryAfter = parseRetryAfter(response.headers?.get('Retry-After'));
        void response.body?.cancel().catch(() => undefined);
        throw new StatusReadError(response.status, retryAfter);
      }
      try {
        return await response.json();
      } catch (error) {
        // Fetch rejects body transport failures with TypeError. SyntaxError
        // (invalid JSON) and an aborted request are not recovery evidence.
        if (error instanceof TypeError && !controller.signal.aborted) throw new StatusReadError(503);
        throw error;
      }
    }, {
      signal: controller.signal,
      shouldRetry: error => error instanceof StatusReadError && isTransientHttpStatus(error.status),
      retryAfter: error => error instanceof StatusReadError ? error.retryAfter : 0,
    });
    if (!payload || typeof payload !== "object" || !("data" in payload) || !isRecovery(payload.data)) return { error: unavailable };
    return { data: payload.data };
  };
  try {
    return await Promise.race([read(), timeout]);
  } catch (error) {
    return { error: error instanceof StatusReadError && (error.status === 401 || error.status === 403)
      ? "Checkout recovery requires authorized POS access." : unavailable };
  } finally {
    clearTimeout(timer);
  }
}