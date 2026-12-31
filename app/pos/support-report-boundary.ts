import "server-only";

import { checkRateLimit, getCachedJson, hashRedisKeyPart, setCachedJson } from "@/lib/redis/control-plane";
import { requirePosSiteAccess } from "./actions/site-access";
import { getPosSyncErrorEmailConfig, sendPosSyncErrorEmail } from "./sync-error-email";
import { posSyncErrorReportSchema } from "./sync-error-report";
import { supportEvidence } from "./support-order-context";

const WINDOW_SECONDS = 15 * 60;
const AUTOMATIC_RECEIPT_SECONDS = 30 * 24 * 60 * 60;
const UNAVAILABLE = "POS sync error reporting is temporarily unavailable";
const fail = (status: number, error: string) => ({ status, body: { error } });
const accepted = () => ({ status: 200, body: { ok: true as const } });

export async function submitPosSyncReport(input: unknown, manualOnly = false) {
  try {
    const parsed = posSyncErrorReportSchema.safeParse(input);
    if (!parsed.success || (manualOnly && parsed.data.source !== "manual")) return fail(400, "Invalid POS sync error report");
    const report = parsed.data;
    const access = await requirePosSiteAccess(report.siteId);
    if ("error" in access) {
      return access.error === "Not authenticated" ? fail(401, "Not authenticated") : fail(403, "Forbidden");
    }

    const config = getPosSyncErrorEmailConfig();
    if (!config) return fail(503, "POS sync error email is not configured");

    // Retry counts and updatedAt advance in the background, even if the failure
    // and its evidence are identical. They are not part of the report identity.
    let receipt: string | undefined;
    if (report.source !== "manual") {
      // Share confirmed automatic sends across operators and devices at this site.
      const identity = [config.recipient, report.siteId, report.operation, report.clientMutationId, report.stage, report.error];
      receipt = `pos:auto-acceptance:v1:${await hashRedisKeyPart(JSON.stringify(identity))}`;
    } else if (report.clientMutationId) {
      const diagnostic = { ...report, attempts: undefined, orderContext: supportEvidence(report.orderContext) };
      receipt = `pos:manual-acceptance:v1:${await hashRedisKeyPart(JSON.stringify([access.user.id, config.recipient, diagnostic]))}`;
    }
    if (receipt && await getCachedJson(receipt) === true) return accepted();

    const siteHash = await hashRedisKeyPart(report.siteId);
    const userHash = await hashRedisKeyPart(access.user.id);
    const mutationHash = report.clientMutationId ? await hashRedisKeyPart(report.clientMutationId) : undefined;
    const reportBucket = report.source === "manual" ? "manual-report" : "report";
    const quota = report.source === "manual" ? "rl:v1:pos-sync-error:manual" : "rl:v1:pos-sync-error";
    // Count even failed sends. Suppress repeats before charging aggregate limits.
    for (const [key, limit] of [
      [`rl:v1:pos-sync-error:${reportBucket}:${siteHash}:${report.operation}:${mutationHash ?? "none"}`, 1],
      [`${quota}:site:${siteHash}`, 10], [`${quota}:user:${userHash}`, 10],
    ] as const) {
      const admission = await checkRateLimit(key, { limit, windowSeconds: WINDOW_SECONDS, failureMode: "closed" });
      if (admission.unavailable) return fail(503, UNAVAILABLE);
      if (!admission.allowed) return fail(429, "POS sync error report limit reached. Try again later.");
    }
    const result = await sendPosSyncErrorEmail(config, report, userHash, mutationHash);
    if ("error" in result) return fail(result.status, result.error);
    // Retain the receipt for retry after a lost browser response. Cache failure does
    // not negate the acceptance we just verified; it only prevents later reuse.
    if (receipt) await setCachedJson(receipt, true, report.source === "manual" ? 3600 : AUTOMATIC_RECEIPT_SECONDS).catch(() => false);
    return accepted();
  } catch {
    return fail(503, UNAVAILABLE);
  }
}