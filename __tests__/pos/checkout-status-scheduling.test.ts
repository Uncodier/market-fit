import type { PosOutboxRow } from "@/app/pos/local/types";
import { drainPosOutbox, getPosSyncStatus, refreshPosSyncCounts, syncPosCheckout } from "@/app/pos/local/sync-engine";
import { checkoutPosCart as checkoutCart } from "@/app/pos/operation-client";
import { reconcilePosCheckoutStatus } from "@/app/pos/actions/reconcile-checkout";
import { getPosDb } from "@/app/pos/local/db";
import { listOutbox, updateOutboxRow } from "@/app/pos/local/outbox";
import { reconcilePosCheckout } from "@/app/pos/local/checkout-recovery";

jest.mock("@/app/pos/local/location-permission-state", () => {
  const permission = (siteId: string) => ({ siteId, userId: siteId === "site" ? "cashier" : siteId, role: "collaborator", generation: 1 });
  return { getPosPermissionLease: permission, requirePosPermission: permission,
    isPosPermissionCurrent: () => true, subscribePosPermission: () => () => {} };
});
jest.mock("@/app/pos/operation-client", () => ({ checkoutPosCart: jest.fn(), createPosLead: jest.fn() }));
jest.mock("@/app/commerce/ticket-check-in", () => ({ checkInTicket: jest.fn() }));
jest.mock("@/app/pos/catalog-revision-client", () => ({ fetchPosCatalogRevision: async () => ({ data: "revision" }) }));
jest.mock("@/app/pos/read-client", () => ({ fetchPosOpenOrders: jest.fn() }));
jest.mock("@/app/orders/actions", () => ({ updateOrderNotes: jest.fn() }));
jest.mock("@/app/pos/actions/report-sync-error", () => ({ reportPosSyncError: async () => ({ ok: true }) }));
jest.mock("@/app/pos/actions/reconcile-checkout", () => ({ reconcilePosCheckoutStatus: jest.fn() }));
jest.mock("@/app/pos/local/db", () => ({ getPosDb: jest.fn() }));
jest.mock("@/app/pos/local/outbox", () => ({
  listOutbox: jest.fn(), updateOutboxRow: jest.fn(), mapLocalId: jest.fn(), getServerIdForLocal: jest.fn(),
}));
jest.mock("@/app/pos/local/snapshot-pull", () => ({
  pullAndStorePosCatalogSnapshot: async () => ({ ok: true }), applyPosOpenOrders: jest.fn(),
}));

function payment(id: string): PosOutboxRow {
  return { id, siteId: "site", clientMutationId: id, kind: "checkout", status: "pending", attempts: 0,
    createdAt: "2026-10-22T10:00:00Z", updatedAt: "2026-10-22T10:00:00Z",
    payload: { kind: "checkout", data: { siteId: "site", userId: "cashier", clientMutationId: id,
      source: "pos", fulfillment: "pickup", lines: [], payments: [{ paymentId: `receipt-${id}`, method: "cash", amount: 10 }],
    } },
  };
}

it("runs targeted checkout while real recovery HTTP hangs, without putting a status action in the dispatcher", async () => {
  jest.useFakeTimers();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  const rows = [{ ...payment("old"), status: "failed" as const }, payment("target")];
  jest.mocked(listOutbox).mockImplementation(async () => rows.map((row) => ({ ...row })));
  jest.mocked(updateOutboxRow).mockImplementation(async (id, patch) => { Object.assign(rows.find((row) => row.id === id)!, patch); });
  jest.mocked(getPosDb).mockReturnValue({
    meta: { get: jest.fn() }, outbox: { get: async (id: string) => rows.find((row) => row.id === id) },
    transaction: async (_mode: string, _table: unknown, work: () => Promise<void>) => work(),
  } as unknown as ReturnType<typeof getPosDb>);
  jest.mocked(fetch).mockReturnValue(new Promise(() => {}));
  jest.mocked(checkoutCart).mockResolvedValue({
    success: true, orderId: "confirmed", saleId: "sale", publicAccessToken: "test-public-access-token",
    orderNumber: "TEST-001", status: "completed", total: 10, currency: "USD",
    createdAt: "2026-10-22T10:00:00Z", kitchenDelta: null, notes: null, fulfillment: "pickup",
  });
  try {
    const background = drainPosOutbox("site");
    for (let i = 0; i < 40; i++) await Promise.resolve();
    expect(fetch).toHaveBeenCalledWith("/api/pos/checkout-status", expect.objectContaining({ method: "POST" }));
    await syncPosCheckout("site", "target");
    expect(rows[1]).toMatchObject({ status: "synced", resultOrderId: "confirmed" });
    expect(checkoutCart).toHaveBeenCalledTimes(1);
    expect(reconcilePosCheckoutStatus).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(8_000);
    await background;
    expect(jest.mocked(fetch).mock.calls[0][1]!.signal!.aborted).toBe(true);
    expect(rows[0].status).toBe("failed");
    expect(checkoutCart).toHaveBeenCalledTimes(1);
    expect(reconcilePosCheckoutStatus).not.toHaveBeenCalled();
  } finally {
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

it.each(["recorded", "cancelled", "send", "duplicate", "conflict", "processing", "unknown"])(
  "reconciles %s on the normal sync cycle without dispatching a second checkout", async scenario => {
    jest.clearAllMocks();
    const siteId = "11111111-1111-4111-8111-111111111111", orderId = "22222222-2222-4222-8222-222222222222";
    const saleId = "33333333-3333-4333-8333-333333333333", send = scenario === "send";
    const row: PosOutboxRow = { ...payment("original"), siteId, status: "failed", attempts: 1,
      checkoutRetryAfter: Date.now() - 1, lastError: "Sync timed out", ...(send && { recoveryState: "review_required" as const }),
      payload: { kind: "checkout", data: { siteId, userId: siteId, source: "pos", clientMutationId: "original",
        fulfillment: "pickup", originLocationId: siteId, lines: [{ catalogItemId: siteId, quantity: 1, clientLineKey: orderId }],
        posOperationIdentity: { version: 1, deviceId: siteId, createdAt: "2026-10-22T10:00:00Z" },
        ...(send ? { intent: "send" as const, payments: [] } : { existingOrderId: orderId, intent: "pay" as const,
          expectedOrderVersion: "original", registerSessionId: siteId, payments: [{ paymentId: siteId, amount: 10, method: "cash" }] }),
      } } };
    const original = JSON.stringify(row.payload.data);
    jest.mocked(listOutbox).mockResolvedValue([row]);
    jest.mocked(updateOutboxRow).mockImplementation(async (_id, patch) => { Object.assign(row, patch); });
    jest.mocked(getPosDb).mockReturnValue({ meta: { get: jest.fn() }, outbox: { get: async () => ({ ...row }) }, idMaps: {},
      transaction: async (_mode: string, _table: unknown, work: () => Promise<void>) => work(),
    } as unknown as ReturnType<typeof getPosDb>);
    const reply = (data: unknown) => ({ ok: true, json: async () => ({ data }) }) as Response;
    const http = jest.mocked(fetch);
    if (!send) http.mockResolvedValueOnce(reply({ message: "Checking", orderId,
      ...(scenario === "recorded" ? { state: "payment_recorded", saleId } : {
        state: scenario === "processing" ? "processing" : ["duplicate", "unknown"].includes(scenario) ? "not_found" : "review_required",
      }),
    }));
    if (scenario === "unknown") http.mockRejectedValueOnce(new Error("Disconnected"));
    else if (scenario !== "processing") http.mockResolvedValueOnce(reply({ message: "Reconciled", orderId,
      ...(scenario === "recorded" ? { state: "completed", saleId, result: { success: true, orderId, saleId } }
        : scenario === "conflict" ? { state: "review_required" }
        : { state: "rejected", ...(scenario !== "duplicate" && { orderCancelled: true }) }),
    }));
    await refreshPosSyncCounts(siteId);
    if (!send) expect(getPosSyncStatus(siteId)).toMatchObject({ pendingCount: 1, recoveringCount: 1, failedCount: 0, lastError: null });
    await drainPosOutbox(siteId);
    await refreshPosSyncCounts(siteId);
    expect(checkoutCart).not.toHaveBeenCalled();
    expect(http.mock.calls.map(call => call[0])).toEqual([...(send ? [] : ["/api/pos/checkout-status"]),
      ...(scenario === "processing" ? [] : ["/api/pos/checkout-reconcile"])]);
    expect(JSON.stringify(row.payload.data)).toBe(original);
    expect(row.attempts).toBe(1);
    if (scenario === "recorded") expect(row).toMatchObject({ status: "synced", resultOrderId: orderId, resultSaleId: saleId });
    else if (["unknown", "processing", "conflict"].includes(scenario)) {
      expect(row.recoveryState).toBe("review_required");
      expect(getPosSyncStatus(siteId).failedCount).toBe(scenario === "conflict" ? 1 : 0);
    } else {
      expect(row).toMatchObject({ recoveryState: "rejected", recoveryOrderId: orderId });
      expect(!!row.orderCancelled).toBe(scenario !== "duplicate");
      expect(getPosSyncStatus(siteId)).toMatchObject({ failedCount: 0, pendingCount: 0, lastError: null });
    }
  },
);

it("leaves the local payment, payload, and attempt counters untouched when a direct status read times out", async () => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  const row = payment("unconfirmed");
  const original = JSON.parse(JSON.stringify(row));
  jest.mocked(getPosDb).mockReturnValue({ outbox: { get: async () => row } } as unknown as ReturnType<typeof getPosDb>);
  jest.mocked(fetch).mockReturnValue(new Promise(() => {}));
  try {
    const pending = reconcilePosCheckout("site", row.id).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(8_000);
    expect(await pending).toEqual(new Error("Payment status check timed out. Keep the original operation and try again."));
    expect(row).toEqual(original);
    expect(updateOutboxRow).not.toHaveBeenCalled();
    expect(checkoutCart).not.toHaveBeenCalled();
    expect(reconcilePosCheckoutStatus).not.toHaveBeenCalled();
  } finally {
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});