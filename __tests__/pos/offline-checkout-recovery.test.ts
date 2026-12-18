import { reconcilePosCheckout } from "@/app/pos/local/checkout-recovery";
import { getPosDb } from "@/app/pos/local/db";
import { getPosPermissionLease, type PosPermissionLease } from "@/app/pos/local/location-permission-state";
import { fetchPosCheckoutStatus } from "@/app/pos/checkout-status-client";
import { updateOutboxRow } from "@/app/pos/local/outbox";
import type { PosOutboxRow } from "@/app/pos/local/types";

jest.mock("@/app/pos/local/location-permission-state", () => ({
  getPosPermissionLease: jest.fn(),
  requirePosPermission: () => getPosPermissionLease("site"),
  isPosPermissionCurrent: (token: PosPermissionLease) => token.generation === getPosPermissionLease("site")?.generation,
}));
jest.mock("@/app/pos/local/db", () => ({ getPosDb: jest.fn() }));
jest.mock("@/app/pos/checkout-status-client", () => ({ fetchPosCheckoutStatus: jest.fn() }));
jest.mock("@/app/pos/local/outbox", () => ({ updateOutboxRow: jest.fn(), mapLocalId: jest.fn() }));
jest.mock("@/app/pos/local/sync-engine", () => ({ refreshPosSyncCounts: jest.fn() }));
const grant: PosPermissionLease = { userId: "actor", siteId: "site", generation: 1, role: "owner", expiresAt: Infinity, remoteGeneration: 1 };
const row: PosOutboxRow = { id: "row", siteId: "site", kind: "checkout", status: "failed", attempts: 1,
  createdAt: "", updatedAt: "", clientMutationId: "mutation", payload: { kind: "checkout", data: {
    userId: "actor", siteId: "site", clientMutationId: "mutation", lines: [], fulfillment: "pickup", source: "pos",
  } } };
const read = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  jest.mocked(getPosPermissionLease).mockReturnValue(grant);
  read.mockResolvedValue(row);
  jest.mocked(getPosDb).mockReturnValue({ outbox: { get: read },
    transaction: async (_mode: string, _tables: unknown, action: () => Promise<void>) => action(),
  } as unknown as ReturnType<typeof getPosDb>);
});

it.each(["before", "during local read"])("does not start payment status requests offline %s", async (when) => {
  const offline = () => jest.mocked(getPosPermissionLease).mockReturnValue({ ...grant, offline: true });
  if (when === "before") offline();
  else read.mockImplementationOnce(async () => { offline(); return row; });
  await expect(reconcilePosCheckout("site", row.id)).rejects.toThrow("verify POS access");
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expect(updateOutboxRow).not.toHaveBeenCalled();
});

it("applies explicit evidence returned after going offline to the same local scope", async () => {
  jest.mocked(fetchPosCheckoutStatus).mockImplementationOnce(async () => {
    jest.mocked(getPosPermissionLease).mockReturnValue({ ...grant, offline: true });
    return { data: { state: "rejected", message: "No payment was recorded" } };
  });
  await expect(reconcilePosCheckout("site", row.id)).resolves.toMatchObject({ state: "rejected" });
  expect(updateOutboxRow).toHaveBeenCalledWith(row.id, expect.objectContaining({ status: "failed", recoveryState: "rejected" }));
});

it("retains inventory review on a successfully recovered payment", async () => {
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: {
    state: "completed", message: "Confirmed", result: {
      success: true, orderId: "order", saleId: "sale", inventoryReviewRequired: true,
    },
  } });
  await reconcilePosCheckout("site", row.id);
  expect(updateOutboxRow).toHaveBeenCalledWith(row.id, expect.objectContaining({
    status: "synced", inventoryReviewRequired: true,
  }));
});

it.each([{ recoveryState: 'payment_recorded' }, { status: 'synced' }, { resultSaleId: 'recorded-sale' },
  { clientMutationId: 'different-attempt' }, { siteId: 'changed-site' }])(
  'never acknowledges a stale rejection over stronger evidence or a replaced row: %p', async change => {
    read.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, ...change });
    jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: { state: 'rejected', message: 'Rejected' } });
    await expect(reconcilePosCheckout('site', row.id)).rejects.toThrow();
    expect(updateOutboxRow).not.toHaveBeenCalled();
  },
);

it.each([{}, { orderId: "wrong-order" }, { orderId: "order", result: { success: true as const, orderId: "order", saleId: "sale" } }])(
  "keeps the payment fenced if rejection cannot be attributed to the queued server order: %p", async evidence => {
    read.mockResolvedValue({ ...row, payload: { kind: "checkout", data: { ...row.payload.data, existingOrderId: "order" } } });
    jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: { state: "rejected", message: "Rejected", ...evidence } });
    await expect(reconcilePosCheckout("site", row.id)).rejects.toThrow("Payment evidence changed");
    expect(updateOutboxRow).not.toHaveBeenCalled();
  });