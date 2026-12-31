import "server-only";

import { z } from "zod";
import { configuredApiUrl } from "@/lib/http/api-proxy-security";
import { decodeRequestBody, readLimitedRequestBody } from "@/lib/http/read-limited-request-body";
import type { PosSyncErrorReport } from "./sync-error-report";
import type { SupportOrderContext } from "./support-order-context";

const mailboxSchema = z.string().max(254).email().regex(/^[\x21-\x7e]+$/);
const SEND_TIMEOUT_MS = 15_000;
const UNCONFIRMED = "The notification API did not confirm the support email.";
const RATE_LIMITED = "Support email rate limit reached. Try again later.";
const notificationResult = z.object({
  success: z.literal(true),
  data: z.object({ email_sent: z.boolean(), rate_limited: z.boolean().optional() }),
});

export function getPosSyncErrorEmailConfig() {
  const target = configuredApiUrl(null, "/api/agents/tools/system_notification");
  const apiKey = process.env.SERVICE_API_KEY?.trim();
  const recipient = mailboxSchema.safeParse(process.env.POS_SYNC_ERROR_EMAIL || process.env.SUPPORT_EMAIL);
  if (!target || !apiKey || !recipient.success) return null;
  return { target, apiKey, recipient: recipient.data };
}

/** Arbitrary error prose may contain names, addresses or payloads: never forward it. */
function safeErrorDiagnostic(error: string): string {
  const message = error.toLowerCase();
  const http = /^unable to load (?:the pos catalog|open pos orders)\. pos read failed \(http ([45]\d{2})\)\.$/.exec(message);
  if (http) return `POS read failed (HTTP ${http[1]}).`;
  if (message.endsWith("invalid pos response.")) return "POS read returned an invalid response.";
  if (message.includes("read failed or timed out")) return "POS read failed or timed out (cause unavailable).";
  if (/timeout|timed out|aborterror/.test(message)) return "The sync operation timed out.";
  if (/network|failed to fetch|fetch failed|offline/.test(message)) return "A sync network request failed.";
  if (/not authenticated|unauthorized|forbidden|permission denied/.test(message)) {
    return "Sync authentication or authorization failed.";
  }
  if (/waiting for local (lead|order) to sync/.test(message)) return "A local sync dependency is not ready.";
  if (/being refreshed/.test(message)) return "Sync data is being refreshed.";
  if (/insufficient stock|out of stock|inventory|stock availability/.test(message)) {
    return "Sync inventory availability validation failed.";
  }
  if (/stale|order has changed|order changed|order was modified|version conflict/.test(message)) {
    return "Sync encountered a changed order or version conflict.";
  }
  if (/invalid ticket|ticket not found|ticket.*already.*checked|invalid.*ticket code/.test(message)) {
    return "Sync ticket check-in validation failed.";
  }
  if (/indexeddb|database|constraint|duplicate key/.test(message)) return "A sync storage operation failed.";
  return "The sync operation failed. Error details were redacted for privacy.";
}

function orderDiagnosticLines(context: SupportOrderContext): string[] {
  const checkout = context.checkout;
  const fields = [
    ["Queue entry ID", context.outboxId], ["Queued at", context.queuedAt], ["Last updated", context.updatedAt],
    ["Existing order ID", context.existingOrderId], ["Result order ID", checkout?.resultOrderId],
    ["Order number", checkout?.resultOrderNumber], ["Recovery order ID", checkout?.recoveryOrderId],
    ["Result sale ID", checkout?.resultSaleId], ["Recovery sale ID", checkout?.recoverySaleId],
    ["Recovery state", checkout?.recoveryState], ["Intent", checkout?.intent], ["Fulfillment", checkout?.fulfillment],
    ["Register session ID", checkout?.registerSessionId], ["Location ID", checkout?.originLocationId],
  ];
  const lines = ["", "Order details from the POS device (not confirmation of payment):",
    ...fields.filter(([, value]) => value !== undefined).map(([label, value]) => `${label}: ${value}`)];
  if (!checkout) return lines;
  return [...lines,
    `Order lines (showing ${checkout.lines.length} of ${checkout.lineCount}):`,
    ...checkout.lines.map(line => `- Catalog item: ${line.catalogItemId ?? "unknown"}; quantity: ${line.quantity ?? "unknown"}`),
    `Queued payments (showing ${checkout.payments.length} of ${checkout.paymentCount}):`,
    ...checkout.payments.map(p => `- ${p.method ?? "unknown method"}: ${p.amount?.toFixed(2) ?? "unknown amount"}; receipt ID: ${p.receiptId ?? "unavailable"}`),
    ...(checkout.legacyPaymentMethod ? [`Payment method: ${checkout.legacyPaymentMethod}`] : []),
    `Queued payment total: ${checkout.queuedPaymentTotal?.toFixed(2) ?? "unavailable"}`,
  ];
}

export async function sendPosSyncErrorEmail(
  config: NonNullable<ReturnType<typeof getPosSyncErrorEmailConfig>>,
  report: PosSyncErrorReport,
  userFingerprint: string,
  mutationFingerprint?: string,
): Promise<{ ok: true } | { status: 429 | 502; error: string }> {
  const queue = report.queueContext;
  const body = [
    "POS sync error report",
    report.source === "manual" ? "Source: Requested by a POS operator" : "Source: Automatic POS sync",
    `Reported at (UTC): ${new Date().toISOString()}`,
    `Site ID: ${report.siteId}`,
    `Authenticated operator fingerprint (SHA-256): ${userFingerprint}`,
    `Operation: ${report.operation}`,
    ...(report.stage ? [`Sync stage: ${report.stage}`] : []),
    ...(mutationFingerprint ? [`Mutation fingerprint (SHA-256): ${mutationFingerprint}`] : []),
    ...(report.attempts !== undefined ? [`Attempts: ${report.attempts}`] : []),
    `Error: ${safeErrorDiagnostic(report.error)}`,
    ...(queue ? ["", "Queue metadata from the POS device (not confirmation of payment):",
      ...[["Queue entry ID", queue.outboxId], ["Queued at", queue.queuedAt], ["Last updated", queue.updatedAt],
        ["Existing order ID", queue.existingOrderId], ["Register session ID", queue.registerSessionId],
        ["Location ID", queue.originLocationId], ["Intent", queue.intent], ["Order line count", queue.lineCount]]
        .filter(([, value]) => value !== undefined).map(([label, value]) => `${label}: ${value}`),
    ] : []),
    ...(report.source === "manual" && report.orderContext ? orderDiagnosticLines(report.orderContext) : []),
    "",
    "Client-supplied error details and mutation IDs are not included. No outbox payload is included.",
  ].join("\n");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), report.source === "manual" ? 30_000 : SEND_TIMEOUT_MS);
  try {
    const response = await fetch(config.target, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "x-api-key": config.apiKey,
        ...(report.source === "manual" ? { "x-pos-manual-report": "1" } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "notify",
        site_id: report.siteId,
        team_member_email: config.recipient,
        channels: ["email"],
        title: `POS sync error: ${report.operation}`,
        message: body,
      }),
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      await response.body?.cancel();
      return response.status === 429 ? { status: 429, error: RATE_LIMITED }
        : { status: 502, error: UNCONFIRMED };
    }
    const bytes = await readLimitedRequestBody(response, 8_192);
    const result = notificationResult.safeParse(JSON.parse(decodeRequestBody(bytes)));
    if (!result.success) return { status: 502, error: UNCONFIRMED };
    // The tool also returns HTTP 200 for skipped notifications. Never clear an alert for a skip.
    if (result.data.data.rate_limited) return { status: 429, error: report.source === "manual" ? RATE_LIMITED
      : "Support email is limited to once per hour for this site and mailbox. Try again later." };
    if (!result.data.data.email_sent) return { status: 502, error: UNCONFIRMED };
    return { ok: true };
  } catch {
    return { status: 502, error: UNCONFIRMED };
  } finally {
    clearTimeout(timer);
  }
}