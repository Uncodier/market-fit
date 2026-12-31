/** @jest-environment node */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { transformSync } from "next/dist/build/swc";
import { reportPosSyncError } from "@/app/pos/actions/report-sync-error";
import { checkRateLimit, hashRedisKeyPart } from "@/lib/redis/control-plane";
import { executeRedisCommand } from "@/lib/redis/upstash-rest";
import { createClient } from "@/lib/supabase/server";
import type { PosSyncErrorReport } from "@/app/pos/sync-error-report";
import { buildSupportOrderContext, buildSyncQueueContext } from "@/app/pos/support-order-context";
import type { PosOutboxRow } from "@/app/pos/local/types";

jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
jest.mock("@/lib/redis/upstash-rest", () => ({ executeRedisCommand: jest.fn() }));
jest.mock("@/lib/redis/control-plane", () => {
  const actual = jest.requireActual<typeof import("@/lib/redis/control-plane")>("@/lib/redis/control-plane");
  return { ...actual, checkRateLimit: jest.fn(actual.checkRateLimit), hashRedisKeyPart: jest.fn() };
});

const siteId = "d273a47a-7b20-4bbb-8e77-9d6701e8b9f0";
const otherSiteId = "51c1609a-621e-4a18-9ef9-140ec73e9948";
const userId = "37cd48af-9242-4f06-b661-03c8f178de89";
const report: PosSyncErrorReport = {
  siteId, operation: "catalog", error: "Failed to load POS catalog data",
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const envKeys = ["POS_SYNC_ERROR_EMAIL", "SUPPORT_EMAIL", "API_SERVER_URL", "NEXT_PUBLIC_API_SERVER_URL", "SERVICE_API_KEY", "SENDGRID_API_KEY", "SENDGRID_FROM_EMAIL"] as const;
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const getUser = jest.fn();
const rpc = jest.fn();
const counters = new Map<string, number>();
const receipts = new Map<string, string>();
const fetchMock = jest.mocked(fetch);

function sentEmail() {
  const options = fetchMock.mock.calls[0]?.[1];
  return JSON.parse(String(options?.body)) as {
    team_member_email: string;
    title: string;
    message: string;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  counters.clear();
  receipts.clear();
  process.env.POS_SYNC_ERROR_EMAIL = "pos-diagnostics@example.test";
  delete process.env.SUPPORT_EMAIL;
  delete process.env.SENDGRID_API_KEY;
  delete process.env.SENDGRID_FROM_EMAIL;
  delete process.env.NEXT_PUBLIC_API_SERVER_URL;
  process.env.API_SERVER_URL = "https://notification-api.example.test";
  process.env.SERVICE_API_KEY = "test-service-key";
  getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  rpc.mockImplementation(async (name: string) => {
    if (name === "current_user_site_role") return { data: "owner", error: null };
    if (name === "current_user_has_site_location_restrictions") return { data: false, error: null };
    throw new Error(`Unexpected RPC: ${name}`);
  });
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc } as never);
  jest.mocked(hashRedisKeyPart).mockImplementation(async (value) => hash(value));
  jest.mocked(executeRedisCommand).mockImplementation(async (command) => {
    if (command[0] === "GET") return { configured: true, result: receipts.get(String(command[1])) ?? null } as never;
    if (command[0] === "SET") {
      receipts.set(String(command[1]), String(command[2]));
      return { configured: true, result: "OK" } as never;
    }
    const key = String(command[3]);
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return { configured: true, result: [count, 900_000] } as never;
  });
  fetchMock.mockReset().mockImplementation(async () => Response.json({ success: true, data: { email_sent: true } }));
});

afterEach(() => {
  jest.useRealTimers();
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe("POS sync error report authorization", () => {
  it("requires a valid authenticated identity before admission or email", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await reportPosSyncError(report)).toEqual({ error: "Not authenticated" });
    expect(rpc).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("denies another site using the session-scoped role check", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await reportPosSyncError({ ...report, siteId: otherSiteId })).toEqual({ error: "Forbidden" });
    expect(rpc).toHaveBeenCalledWith("current_user_site_role", { p_site_id: otherSiteId });
    expect(hashRedisKeyPart).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not reveal session or role-provider exceptions", async () => {
    getUser.mockRejectedValue(new Error("Bearer private-auth-secret"));
    expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error reporting is temporarily unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POS sync error report validation", () => {
  it.each([
    null, [], "error", {},
    { ...report, siteId: "demo-site" },
    { ...report, siteId: "00000000-0000-0000-0000-000000000000" },
    { ...report, operation: "send_email" },
    { ...report, error: "   " },
    { ...report, error: "x".repeat(2001) },
    { ...report, error: { message: "failed" } },
    { ...report, attempts: -1 },
    { ...report, attempts: 1.5 },
    { ...report, attempts: "2" },
    { ...report, attempts: 1_000_001 },
    { ...report, clientMutationId: "" },
    { ...report, clientMutationId: " \t" },
    { ...report, clientMutationId: "mutation\nrecipient@example.test" },
    { ...report, clientMutationId: "x".repeat(129) },
    { ...report, payload: { email: "customer@example.test" } },
    { ...report, recipient: "attacker@example.test" },
    { ...report, userId: "attacker" },
  ])("rejects malformed or extra input %# without sending", async (input) => {
    expect(await reportPosSyncError(input)).toEqual({ error: "Invalid POS sync error report" });
    expect(createClient).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["catalog", "orders", "outbox", "checkout", "check_in", "create_lead", "update_order_notes"])(
    "accepts the %s operation with a bounded local mutation ID", async (operation) => {
      expect(await reportPosSyncError({ ...report, operation, clientMutationId: "local_mutation-12", attempts: 0 })).toEqual({ ok: true });
      expect(sentEmail().title).toBe(`POS sync error: ${operation}`);
      expect(sentEmail().message).toContain("Attempts: 0");
    },
  );
});

describe("server-owned recipient and privacy", () => {
  it("uses only the authenticated API notification tool and the configured support mailbox", async () => {
    process.env.SUPPORT_EMAIL = "general@example.test";
    process.env.NEXT_PUBLIC_API_SERVER_URL = "https://other-api.example.test";
    expect(await reportPosSyncError(report)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(new URL("https://notification-api.example.test/api/agents/tools/system_notification"), expect.objectContaining({
      method: "POST", redirect: "error", cache: "no-store", signal: expect.any(AbortSignal),
      headers: { "x-api-key": "test-service-key", "Content-Type": "application/json" },
    }));
    expect(sentEmail()).toEqual({ action: "notify", site_id: siteId, channels: ["email"],
      team_member_email: "pos-diagnostics@example.test", title: "POS sync error: catalog", message: expect.any(String) });
    expect(rpc).toHaveBeenCalledWith("current_user_site_role", { p_site_id: siteId });
  });

  it.each(["POS_SYNC_ERROR_EMAIL", "API_SERVER_URL", "SERVICE_API_KEY"])("explicitly rejects missing %s", async (key) => {
    delete process.env[key];
    expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error email is not configured" });
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["a@example.test,b@example.test", "Name <a@example.test>", "a@example.test\r\nBcc: b@example.test"])(
    "rejects an invalid or multiple configured recipient %#", async (recipient) => {
      process.env.POS_SYNC_ERROR_EMAIL = recipient;
      process.env.SUPPORT_EMAIL = "general@example.test";
      expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error email is not configured" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(["http://external.example.test", "https://user:password@external.example.test", "https://external.example.test/path"])("rejects an unsafe API origin %#", async (url) => {
    process.env.API_SERVER_URL = url;
    expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error email is not configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, ""])("uses the general mailbox and configured public API origin without a POS override (%s)", async (override) => {
    delete process.env.API_SERVER_URL;
    process.env.NEXT_PUBLIC_API_SERVER_URL = "https://fallback-api.example.test";
    if (override === undefined) delete process.env.POS_SYNC_ERROR_EMAIL;
    else process.env.POS_SYNC_ERROR_EMAIL = override;
    process.env.SUPPORT_EMAIL = "general@example.test";
    expect(await reportPosSyncError(report)).toEqual({ ok: true });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://fallback-api.example.test/api/agents/tools/system_notification");
    expect(sentEmail().team_member_email).toBe("general@example.test");
  });

  it("drops arbitrary PII, credentials, HTML, URLs and serialized payloads rather than forwarding prose", async () => {
    const mutation = "customer@example.test / local secret";
    const error = 'Customer Jane Doe customer@example.test +1 555 123 4567, 25 Private Street, Bearer token123 api_key=private-key <img src=x> https://private.test/?token=secret {"notes":"private notes","password":"secret"}';
    expect(await reportPosSyncError({ ...report, error, clientMutationId: mutation, attempts: 3 })).toEqual({ ok: true });
    const email = sentEmail();
    const serialized = JSON.stringify(email);
    for (const privateText of ["Jane Doe", "customer@example.test", "555 123 4567", "Private Street", "token123", "private-key", "<img", "private.test", "private notes", mutation]) {
      expect(serialized).not.toContain(privateText);
    }
    expect(email.message).toContain("Error details were redacted for privacy");
    expect(email.message).toContain(`Mutation fingerprint (SHA-256): ${hash(mutation)}`);
    expect(email.message).toContain("Attempts: 3");
  });

  it.each([
    ["Unable to load open POS orders. POS read failed (HTTP 503).", "POS read failed (HTTP 503)."],
    ["Unable to load the POS catalog. Invalid POS response.", "POS read returned an invalid response."],
    ["Timeout: Jane Doe private@example.test", "The sync operation timed out."],
    ["Failed to fetch https://private.test?token=secret", "A sync network request failed."],
    ["Forbidden for customer@example.test", "Sync authentication or authorization failed."],
    ["Waiting for local lead to sync Jane Doe", "A local sync dependency is not ready."],
    ["Open orders are being refreshed private payload", "Sync data is being refreshed."],
    ["Insufficient stock for Private Product customer@example.test", "Sync inventory availability validation failed."],
    ["Order has changed for Jane Doe", "Sync encountered a changed order or version conflict."],
    ["Invalid ticket code PRIVATE-CODE customer@example.test", "Sync ticket check-in validation failed."],
    ["duplicate key violates constraint: private@example.test", "A sync storage operation failed."],
  ])("keeps only a fixed diagnostic category for %#", async (error, diagnostic) => {
    await reportPosSyncError({ ...report, error });
    expect(sentEmail().message).toContain(`Error: ${diagnostic}`);
    expect(sentEmail().message).not.toContain(error);
  });
});

describe("manual order diagnostics", () => {
  const orderId = "7cfc01fc-de2b-464d-8230-63c98235b714";
  const itemId = "eb798717-fe87-44e9-9e69-ec14129e95df";
  const receiptId = "f0319c77-45f6-43b6-8de2-3c5eb8b8f77b";
  const row: PosOutboxRow = {
    id: "1ac7e293-6e57-4183-842c-5c606a31ce39", siteId, kind: "checkout", clientMutationId: "local_mutation-12",
    createdAt: "2026-11-13T14:15:00Z", updatedAt: "2026-11-13T14:16:00Z", attempts: 2, status: "failed",
    recoveryState: "review_required", recoveryOrderId: orderId, resultOrderNumber: "ORD-123456",
    payload: { kind: "checkout", data: { siteId, userId, clientMutationId: "local_mutation-12", source: "pos",
      intent: "pay", fulfillment: "pickup", lines: [{ catalogItemId: itemId, quantity: 2 }],
      payments: [{ method: "cash", amount: 12.34, paymentId: receiptId }],
      existingOrderId: orderId, notes: "private notes", shippingAddress: { street: "private street" },
      expectedOrderVersion: "private snapshot", publicAccessToken: "secret", customerEmail: "customer@example.test",
    } },
  };
  const orderContext = buildSupportOrderContext(row)!;
  const manual = { ...report, source: "manual", operation: "checkout", orderContext };

  it("adds traceable metadata without including customer, item or payment details in automatic reports", async () => {
    const queueContext = buildSyncQueueContext(row);
    const automatic = { ...report, operation: "checkout", stage: "dispatch", clientMutationId: row.clientMutationId, queueContext };
    expect(await reportPosSyncError(automatic)).toEqual({ ok: true });
    const message = sentEmail().message;
    for (const field of ["Source: Automatic POS sync", "Reported at (UTC):", hash(userId), "Sync stage: dispatch",
      `Queue entry ID: ${row.id}`, `Queued at: ${row.createdAt}`, `Existing order ID: ${orderId}`, "Intent: pay", "Order line count: 1"]) {
      expect(message).toContain(field);
    }
    for (const text of [userId, itemId, receiptId, "12.34", "customer@example.test", "private notes", "secret"]) {
      expect(JSON.stringify(queueContext)).not.toContain(text);
      expect(message).not.toContain(text);
    }
    for (const patch of [{ stage: "private" }, { operation: "catalog" }, { operation: "check_in" },
      { queueContext: { ...queueContext, payments: [] } }, { queueContext: { outboxId: "private" } }]) {
      expect(await reportPosSyncError({ ...automatic, ...patch })).toEqual({ error: "Invalid POS sync error report" });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the queued checkout details, never the raw checkout or private text", async () => {
    expect(await reportPosSyncError(manual)).toEqual({ ok: true });
    for (const text of [`Queue entry ID: ${row.id}`, `Queued at: ${row.createdAt}`, `Existing order ID: ${orderId}`,
      `Recovery order ID: ${orderId}`, "Order number: ORD-123456", "Recovery state: review_required", "Intent: pay",
      `Catalog item: ${itemId}; quantity: 2`, `cash: 12.34; receipt ID: ${receiptId}`, "Queued payment total: 12.34"]) {
      expect(sentEmail().message).toContain(text);
    }
    for (const text of [userId, "private notes", "private street", "private snapshot", "secret", "customer@example.test"]) {
      expect(JSON.stringify(orderContext)).not.toContain(text);
      expect(sentEmail().message).not.toContain(text);
    }
  });

  it("reports the local reference for a notes failure without sending the note or any checkout fields", async () => {
    const orderContext = buildSupportOrderContext({ ...row, kind: "update_order_notes", payload: {
      kind: "update_order_notes", data: { siteId, orderId: `local_${orderId}`, clientMutationId: row.clientMutationId, notes: "private notes" },
    } });
    expect(await reportPosSyncError({ ...manual, operation: "update_order_notes", orderContext })).toEqual({ ok: true });
    expect(sentEmail().message).toContain(`Existing order ID: local_${orderId}`);
    expect(sentEmail().message).not.toMatch(/private notes|Queued payments/);
    expect(buildSupportOrderContext({ ...row, kind: "check_in", payload: { kind: "check_in", data: {
      siteId, code: "private ticket", clientMutationId: row.clientMutationId,
    } } })).toBeUndefined();
  });

  it("handles a checkout with no server ID, legacy values and truncated previews without losing totals", async () => {
    if (row.payload.kind !== "checkout") throw new Error("Expected a checkout");
    const orderContext = buildSupportOrderContext({ ...row, recoveryOrderId: null, resultOrderNumber: "private text",
      payload: { kind: "checkout", data: { ...row.payload.data, existingOrderId: undefined,
        lines: Array(12).fill({ catalogItemId: "private text", quantity: 1 }),
        payments: Array(11).fill({ method: "private text", amount: 1.05 }),
      } },
    });
    expect(await reportPosSyncError({ ...manual, orderContext })).toEqual({ ok: true });
    expect(sentEmail().message).toContain(`Queue entry ID: ${row.id}`);
    expect(sentEmail().message).toContain("Order lines (showing 10 of 12)");
    expect(sentEmail().message).toContain("Queued payments (showing 10 of 11)");
    expect(sentEmail().message).toContain("Queued payment total: 11.55");
    expect(sentEmail().message).not.toMatch(/private text|Existing order ID:|Recovery order ID:/);
  });

  it.each([
    { source: undefined }, { operation: "create_lead" }, { operation: "update_order_notes" },
    { orderContext: { ...orderContext, notes: "private" } },
    { orderContext: { ...orderContext, existingOrderId: "local_private" } },
    { orderContext: { ...orderContext, checkout: { ...orderContext.checkout, payments: [{ method: "private" }] } } },
    { orderContext: { ...orderContext, checkout: { ...orderContext.checkout, lines: Array(11).fill({}) } } },
  ])("rejects out-of-scope, unbounded or private diagnostic input %#", async patch => {
    expect(await reportPosSyncError({ ...manual, ...patch })).toEqual({ error: "Invalid POS sync error report" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("server rate limits", () => {
  it("reserves independent operator capacity for different cases and deduplicates the same diagnostic", async () => {
    const automatic = { ...report, clientMutationId: "mutation-a" };
    const manual = { ...automatic, source: "manual" };
    expect(await reportPosSyncError(automatic)).toEqual({ ok: true });
    expect(await reportPosSyncError(manual)).toEqual({ ok: true });
    expect(await reportPosSyncError(manual)).toEqual({ ok: true }); // exact confirmed replay, no second email
    expect(await reportPosSyncError({ ...manual, attempts: 2 })).toEqual({ ok: true }); // same failure, refreshed worker count
    expect(await reportPosSyncError({ ...manual, error: "Different diagnostic" })).toHaveProperty("error");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentEmail().message).not.toContain("Requested by a POS operator");
    expect(fetchMock.mock.calls[1][1]?.body).toEqual(expect.stringContaining("Requested by a POS operator"));
    expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty("x-pos-manual-report");
    expect(fetchMock.mock.calls[1][1]?.headers).toHaveProperty("x-pos-manual-report", "1");
    for (const clientMutationId of ["mutation-b", "mutation-c"]) {
      expect(await reportPosSyncError({ ...manual, clientMutationId })).toEqual({ ok: true });
    }
    expect(counters.get(`rl:v1:pos-sync-error:site:${hash(siteId)}`)).toBe(1);
    expect(counters.get(`rl:v1:pos-sync-error:manual:site:${hash(siteId)}`)).toBe(3);
    expect(counters.get(`rl:v1:pos-sync-error:manual:user:${hash(userId)}`)).toBe(3);
  });

  it("hashes identities and applies fail-closed site, user and same-report limits", async () => {
    await reportPosSyncError({ ...report, clientMutationId: "local_12" });
    expect(checkRateLimit).toHaveBeenNthCalledWith(1, `rl:v1:pos-sync-error:report:${hash(siteId)}:catalog:${hash("local_12")}`, { limit: 1, windowSeconds: 900, failureMode: "closed" });
    expect(checkRateLimit).toHaveBeenNthCalledWith(2, `rl:v1:pos-sync-error:site:${hash(siteId)}`, { limit: 10, windowSeconds: 900, failureMode: "closed" });
    expect(checkRateLimit).toHaveBeenNthCalledWith(3, `rl:v1:pos-sync-error:user:${hash(userId)}`, { limit: 10, windowSeconds: 900, failureMode: "closed" });
    expect(executeRedisCommand).toHaveBeenCalledWith(expect.arrayContaining([900_000]));
  });

  it("suppresses repeats even if errors, attempts or UUID letter case change", async () => {
    expect(await reportPosSyncError(report)).toEqual({ ok: true });
    expect(await reportPosSyncError({ ...report, siteId: siteId.toUpperCase(), error: "new error", attempts: 5 })).toEqual({ error: "POS sync error report limit reached. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(counters.get(`rl:v1:pos-sync-error:site:${hash(siteId)}`)).toBe(1);
    expect(counters.get(`rl:v1:pos-sync-error:user:${hash(userId)}`)).toBe(1);
  });

  it("limits unique mutations by aggregate site admission", async () => {
    for (let i = 0; i < 10; i++) {
      expect(await reportPosSyncError({ ...report, clientMutationId: `local_${i}` })).toEqual({ ok: true });
    }
    expect(await reportPosSyncError({ ...report, clientMutationId: "local_11" })).toEqual({ error: "POS sync error report limit reached. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it("admits at most one concurrent same-report send", async () => {
    const results = await Promise.all([reportPosSyncError(report), reportPosSyncError(report)]);
    expect(results).toContainEqual({ ok: true });
    expect(results).toContainEqual({ error: "POS sync error report limit reached. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reuses confirmed automatic sends across operators and rate windows but isolates new diagnoses and sites", async () => {
    const automatic = { ...report, stage: "download" };
    expect(await reportPosSyncError(automatic)).toEqual({ ok: true });
    counters.clear();
    getUser.mockResolvedValue({ data: { user: { id: "another-operator" } }, error: null });
    expect(await reportPosSyncError({ ...automatic, attempts: 9 })).toEqual({ ok: true });
    expect(counters.size).toBe(0);
    expect(await reportPosSyncError({ ...automatic, error: "Failed to fetch" })).toEqual({ ok: true });
    expect(await reportPosSyncError({ ...automatic, siteId: otherSiteId })).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("allows retry after an unconfirmed automatic send and ignores queue bookkeeping once confirmed", async () => {
    const automatic = { ...report, operation: "check_in", clientMutationId: "mutation-a", stage: "dispatch" };
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: { email_sent: false } }));
    expect(await reportPosSyncError(automatic)).toHaveProperty("error");
    expect(receipts.size).toBe(0);
    counters.clear();
    expect(await reportPosSyncError(automatic)).toEqual({ ok: true });
    expect(await reportPosSyncError({ ...automatic, attempts: 4, queueContext: { updatedAt: new Date().toISOString() } })).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("limits the authenticated user even when the requested site changes", async () => {
    counters.set(`rl:v1:pos-sync-error:user:${hash(userId)}`, 10);
    expect(await reportPosSyncError({ ...report, siteId: otherSiteId })).toEqual({ error: "POS sync error report limit reached. Try again later." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{ configured: false }, { configured: true, error: "private Redis URL" }])(
    "fails closed with a generic error when Redis is unavailable %#", async (response) => {
      jest.mocked(executeRedisCommand).mockResolvedValue(response as never);
      expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error reporting is temporarily unavailable" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("does not expose Redis exceptions or send an email", async () => {
    jest.mocked(executeRedisCommand).mockRejectedValue(new Error("rediss://secret@private"));
    expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error reporting is temporarily unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("notification tool failures and action exports", () => {
  const unconfirmed = { error: "The notification API did not confirm the support email." };

  it.each([{}, { success: false, data: { email_sent: true } }, { success: true, data: { notification_sent: true } },
    { success: true, data: { email_sent: false } }, { success: true, data: { email_sent: "false" } },
  ])("does not accept unconfirmed 200 responses %#", async (payload) => {
    fetchMock.mockResolvedValueOnce(Response.json(payload));
    expect(await reportPosSyncError(report)).toEqual(unconfirmed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["{", JSON.stringify({ success: true, data: { email_sent: true }, padding: "x".repeat(8192) })])("rejects malformed or oversized JSON %#", async (body) => {
    fetchMock.mockResolvedValueOnce(new Response(body, { headers: { "content-type": "application/json" } }));
    expect(await reportPosSyncError(report)).toEqual(unconfirmed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tells the operator when the tool skipped the report due to its hourly limit", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: { email_sent: false, rate_limited: true } }));
    expect(await reportPosSyncError(report)).toEqual({ error: "Support email is limited to once per hour for this site and mailbox. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports API throttling without forwarding the upstream error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("private upstream details", { status: 429 }));
    expect(await reportPosSyncError(report)).toEqual({ error: "Support email rate limit reached. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns a generic provider error without reading its body, and counts failed sends", async () => {
    const response = new Response("private upstream details", { status: 400 });
    const text = jest.spyOn(response, "text");
    fetchMock.mockResolvedValue(response);
    expect(await reportPosSyncError(report)).toEqual(unconfirmed);
    expect(text).not.toHaveBeenCalled();
    expect(await reportPosSyncError(report)).toEqual({ error: "POS sync error report limit reached. Try again later." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns a generic error for a network rejection", async () => {
    fetchMock.mockRejectedValue(new Error("Authorization: Bearer private-provider-key"));
    expect(await reportPosSyncError(report)).toEqual(unconfirmed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("aborts a slow notification request without falling back to a second transport", async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
    }));
    const result = reportPosSyncError(report);
    await jest.advanceTimersByTimeAsync(15_000);
    expect(await result).toEqual(unconfirmed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it.each([false, true])("compiles its async-only exports with the installed Next transform (server=%s)", (isReactServerLayer) => {
    const filename = resolve(process.cwd(), "app/pos/actions/report-sync-error.ts");
    const result = transformSync(readFileSync(filename, "utf8"), {
      filename, isServerCompiler: isReactServerLayer,
      jsc: { parser: { syntax: "typescript" }, target: "es2022" },
      serverActions: {
        isReactServerLayer, isDevelopment: true, useCacheEnabled: false,
        hashSalt: "pos-sync-error-report-test", cacheKinds: ["default", "remote", "private"],
      },
    });
    expect(result.code.length).toBeGreaterThan(0);
  });
});