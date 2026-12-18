import type { PosSyncErrorReport } from "./sync-error-report";

const unconfirmed = { error: "No confirmation was received. Keep the operation and try the report again later." };
type ReportResult = { ok: true } | { error: string };

/** One send, outside the serialized Server Action queue. A timeout is not proof of rejection. */
export async function sendManualSupportReport(report: PosSyncErrorReport): Promise<ReportResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<ReportResult>(resolve => {
    // Allow time for access checks, rate admission, the 30s upstream wait and the receipt write.
    timer = setTimeout(() => { resolve(unconfirmed); controller.abort(); }, 45_000);
  });
  const send = async (): Promise<ReportResult> => {
    const response = await fetch("/api/pos/support-report", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(report), signal: controller.signal,
    });
    if (response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return unconfirmed;
    const result: unknown = await response.json();
    if (!result || typeof result !== "object") return unconfirmed;
    if ("error" in result) return !response.ok && typeof result.error === "string" && result.error.length <= 200
      ? { error: result.error } : unconfirmed;
    return response.ok && "ok" in result && result.ok === true ? { ok: true } : unconfirmed;
  };
  try { return await Promise.race([send(), deadline]); }
  catch { return unconfirmed; }
  finally { clearTimeout(timer); }
}