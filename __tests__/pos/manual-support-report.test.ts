/** @jest-environment node */
import { POST } from "@/app/api/pos/support-report/route";
import { sendManualSupportReport } from "@/app/pos/manual-support-report-client";
import { requirePosSiteAccess } from "@/app/pos/actions/site-access";
import * as limits from "@/lib/redis/control-plane";
import type { PosSyncErrorReport } from "@/app/pos/sync-error-report";

jest.mock("server-only", () => ({}));
jest.mock("@/app/pos/actions/site-access", () => ({ requirePosSiteAccess: jest.fn() }));
jest.mock("@/lib/redis/control-plane", () => ({ ...jest.requireActual("@/lib/redis/control-plane"),
  checkRateLimit: jest.fn(), getCachedJson: jest.fn(), setCachedJson: jest.fn(),
}));

const origin = "https://app.example.test";
const headers = { Origin: origin, Host: "app.example.test", "Content-Type": "application/json" };
const siteId = "ec402ad2-538b-467d-a631-1b25327b14e0";
const report: PosSyncErrorReport = { source: "manual", siteId, operation: "checkout", error: "Network timeout",
  attempts: 2, clientMutationId: "original-mutation", orderContext: { checkout: {
    intent: "pay", lineCount: 0, lines: [], paymentCount: 1, payments: [{ method: "cash", amount: 25 }],
  } } };
const request = (body: unknown = report, customHeaders: Record<string, string> = {}) =>
  new Request(`${origin}/api/pos/support-report`, { method: "POST", headers: { ...headers, ...customHeaders }, body: JSON.stringify(body) });
const receipts = new Map<string, unknown>();
const fetchMock = jest.mocked(fetch);
const config = { POS_SYNC_ERROR_EMAIL: "cashier-support@example.test", SERVICE_API_KEY: "test-key", API_SERVER_URL: "https://notification.example.test" };
const saved = Object.entries(config).map(([key]) => [key, process.env[key]] as const);
const accepted = () => Response.json({ success: true, data: { email_sent: true, notification_sent: false,
  whatsapp_sent: false, template_required: false, user_id: null, instance_url: `${origin}/projects` } });

beforeEach(() => {
  jest.resetAllMocks(); receipts.clear(); Object.assign(process.env, config);
  jest.mocked(requirePosSiteAccess).mockResolvedValue({ role: "collaborator", user: { id: "cashier" }, supabase: {} as never });
  jest.mocked(limits.getCachedJson).mockImplementation(async key => receipts.get(key) ?? null);
  jest.mocked(limits.setCachedJson).mockImplementation(async (key, value) => { receipts.set(key, value); return true; });
  jest.mocked(limits.checkRateLimit).mockResolvedValue({ allowed: true, limit: 1, remaining: 0, resetMs: 900_000 });
  fetchMock.mockResolvedValue(accepted());
});
afterEach(() => {
  for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  jest.useRealTimers();
});

it.each([
  [request(report, { Origin: "https://different.example.test" }), 403],
  [request(report, { "Content-Type": "text/plain" }), 415], [request({ extra: "x".repeat(32_768) }), 413],
  [request({ ...report, source: undefined }), 400], [request({ ...report, recipient: "other@example.test" }), 400],
])("rejects cross-origin, oversized or invalid requests before touching receipts or transport %#", async (req, status) => {
  expect((await POST(req as Request)).status).toBe(status);
  expect(limits.getCachedJson).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
});

it.each([["Not authenticated", 401], ["Forbidden", 403], ["This operation requires unrestricted location access", 403]] as const)(
  "reauthorizes before reading any receipt: %s", async (error, status) => {
    jest.mocked(requirePosSiteAccess).mockResolvedValue({ error });
    expect((await POST(request())).status).toBe(status);
    expect(requirePosSiteAccess).toHaveBeenCalledWith(siteId);
    expect(limits.getCachedJson).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
  });

it("recovers an exact lost success response even under rate limiting without another send", async () => {
  const lost = await POST(request());
  expect(lost.status).toBe(200); expect(lost.headers.get("cache-control")).toBe("private, no-store");
  expect(limits.setCachedJson).toHaveBeenCalledWith(expect.stringMatching(/^pos:manual-acceptance:v1:[0-9a-f]{64}$/), true, 3600);
  jest.mocked(limits.checkRateLimit).mockResolvedValue({ allowed: false, limit: 1, remaining: 0, resetMs: 60_000 });
  expect(await (await POST(request())).json()).toEqual({ ok: true });
  expect(await (await POST(request({ ...report, attempts: 3, orderContext: { ...report.orderContext,
    updatedAt: "2026-12-18T12:00:00Z" } }))).json()).toEqual({ ok: true });
  expect(limits.checkRateLimit).toHaveBeenCalledTimes(3);
  for (const patch of [{ operation: "check_in", orderContext: undefined }, { orderContext: undefined },
    { error: "Payment recorded" }, { siteId: "3c9eeac6-966e-4d88-9843-803f44d8a317" }]) {
    expect((await POST(request({ ...report, ...patch }))).status).toBe(429);
  }
  process.env.POS_SYNC_ERROR_EMAIL = "changed@example.test";
  expect((await POST(request())).status).toBe(429);
  process.env.POS_SYNC_ERROR_EMAIL = config.POS_SYNC_ERROR_EMAIL;
  jest.mocked(requirePosSiteAccess).mockResolvedValue({ role: "collaborator", user: { id: "other" }, supabase: {} as never });
  expect((await POST(request())).status).toBe(429);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  [{ success: true, data: { email_sent: false, rate_limited: true } }, 429],
  [{ success: true, data: { email_sent: false, notification_sent: true } }, 502], [{ ok: true }, 502],
])("has no acceptance receipt for skipped or unconfirmed emails %#", async (payload, status) => {
  fetchMock.mockResolvedValue(Response.json(payload));
  expect((await POST(request())).status).toBe(status);
  expect(limits.setCachedJson).not.toHaveBeenCalled();
});

it("sends outside the action queue and accepts a 20-second provider response", async () => {
  jest.useFakeTimers();
  let notify!: () => void;
  let started!: () => void;
  const dispatch = new Promise<void>(resolve => { started = resolve; });
  fetchMock.mockImplementation(async (url, options) => {
    if (url === "/api/pos/support-report") return POST(request(JSON.parse(String(options?.body))));
    return new Promise(resolve => { notify = () => resolve(accepted()); started(); });
  });
  const sending = sendManualSupportReport(report);
  // Let the real hash computation and pending admissions finish before advancing timers.
  await dispatch;
  await jest.advanceTimersByTimeAsync(20_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.every(([, opts]) => !opts?.signal?.aborted)).toBe(true);
  notify(); expect(await sending).toEqual({ ok: true });
});

it.each([[{}, 200], [{ ok: "true" }, 200], [{ ok: true, error: "also failed" }, 200], [{ ok: true }, 502]])(
  "requires an explicit successful HTTP and application acknowledgment %#", async (body, status) => {
    fetchMock.mockResolvedValue(Response.json(body, { status: Number(status) }));
    expect(await sendManualSupportReport(report)).toHaveProperty("error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

it("bounds a stuck browser response without acknowledging or sending a second email", async () => {
  jest.useFakeTimers(); fetchMock.mockReturnValue(new Promise(() => {}));
  const sending = sendManualSupportReport(report);
  await jest.advanceTimersByTimeAsync(45_000);
  expect(await sending).toHaveProperty("error");
  expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});