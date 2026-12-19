import { reportSyncIssue } from "@/app/pos/components/report-sync-issue";
import { reportOutboxToSupport } from "@/app/pos/local/report-outbox-to-support";
import { isPosPermissionCurrent } from "@/app/pos/local/location-permission-state";
import { getPosDb } from "@/app/pos/local/db";
import { sendManualSupportReport } from "@/app/pos/manual-support-report-client";
import type { PosOutboxRow } from "@/app/pos/local/types";

jest.mock("@/app/pos/local/location-permission-state", () => ({ isPosPermissionCurrent: jest.fn(() => true) }));
jest.mock("@/app/pos/local/remote-permission", () => ({
  assertPosRemotePermission: jest.fn(), requirePosRemotePermission: () => ({ generation: 5, userId: "cashier" }),
  PosRemoteAccessUnavailableError: class extends Error {},
}));
jest.mock("@/app/pos/local/sync-engine", () => ({ refreshPosSyncCounts: jest.fn() }));
jest.mock("@/app/pos/local/db", () => ({ getPosDb: jest.fn() }));
jest.mock("@/app/pos/manual-support-report-client", () => ({ sendManualSupportReport: jest.fn() }));

const original: PosOutboxRow = { kind: "checkout", siteId: "site", id: "queue", clientMutationId: "mutation", status: "failed",
  recoveryState: "payment_recorded", attempts: 2, updatedAt: "2026-12-14T11:00:00Z", createdAt: "2026-12-14T10:00:00Z",
  payload: { kind: "checkout", data: { siteId: "site", userId: "cashier", intent: "pay", source: "pos", fulfillment: "pickup",
    clientMutationId: "mutation", lines: [], payments: [{ method: "cash", amount: 100, paymentId: "receipt-1" }] } },
};
let row: PosOutboxRow;
const update = jest.fn(), transaction = jest.fn(), abort = jest.fn();
beforeEach(() => {
  jest.resetAllMocks(); row = original;
  jest.mocked(sendManualSupportReport).mockResolvedValue({ ok: true });
  jest.mocked(isPosPermissionCurrent).mockReturnValue(true);
  update.mockImplementation(async (_id, patch) => { row = { ...row, ...patch }; return 1; });
  transaction.mockImplementation(async (_mode, _table, run) => run({ abort }));
  jest.mocked(getPosDb).mockReturnValue({ outbox: { get: async () => row, update }, transaction } as never);
});
afterEach(() => { jest.useRealTimers(); });

it("waits past the old dialog deadline, deduplicates clicks and clears only the accepted diagnostic", async () => {
  jest.useFakeTimers();
  let finish!: () => void;
  jest.mocked(sendManualSupportReport).mockImplementation(() => new Promise(resolve => { finish = () => resolve({ ok: true }); }));
  const results = Promise.all([reportSyncIssue("site", "queue"), reportSyncIssue("site", "queue")]);
  await jest.advanceTimersByTimeAsync(12_000);
  expect(update).not.toHaveBeenCalled(); expect(sendManualSupportReport).toHaveBeenCalledTimes(1);
  finish(); expect(await results).toEqual(["reported", "reported"]);
  expect(row).toEqual({ ...original, supportReport: { error: null, recoveryState: "payment_recorded" } });
  expect(await reportSyncIssue("site", "queue")).toBe("reported");
  expect(sendManualSupportReport).toHaveBeenCalledTimes(1); expect(update).toHaveBeenCalledTimes(1);
});

it.each([{}, { ok: false }, { error: "Rate limited" }])("clears only the local alert on non-confirmation %#", async invalid => {
  jest.mocked(sendManualSupportReport).mockResolvedValue(invalid as never);
  await expect(reportOutboxToSupport("site", "queue")).resolves.toBe("cleared");
  expect(row).toEqual({ ...original, clearedAlert: { error: null, recoveryState: "payment_recorded" } });
  expect(row.supportReport).toBeUndefined();
});

it.each(["foreign actor", "foreign site", "changed evidence", "revoked access"])("cannot attach a late receipt to %s", async change => {
  jest.mocked(sendManualSupportReport).mockImplementationOnce(async () => {
    if (row.payload.kind !== "checkout") throw new Error("fixture");
    if (change === "foreign actor") row = { ...row, payload: { ...row.payload, data: { ...row.payload.data, userId: "other" } } };
    if (change === "foreign site") row = { ...row, siteId: "other" };
    if (change === "changed evidence") row = { ...row, recoveryOrderId: "4807cf18-d8b5-4019-a99e-a2c28b1671a0" };
    if (change === "revoked access") jest.mocked(isPosPermissionCurrent).mockReturnValue(false);
    return { ok: true };
  });
  expect(await reportOutboxToSupport("site", "queue")).toBe("changed");
  expect(update).not.toHaveBeenCalled();
});

it("distinguishes a storage exception after acceptance from an unconfirmed send", async () => {
  update.mockRejectedValueOnce(new Error("quota exceeded"));
  expect(await reportSyncIssue("site", "queue")).toBe("not_cleared");
  expect(row).toBe(original);
});

it("accepts the same diagnostic if an automatic status check updates the retry bookkeeping during delivery", async () => {
  jest.mocked(sendManualSupportReport).mockImplementationOnce(async () => {
    row = { ...row, attempts: 3, updatedAt: "2026-12-14T12:00:00Z" };
    return { ok: true };
  });
  expect(await reportOutboxToSupport("site", "queue")).toBe("reported");
  expect(row).toMatchObject({ status: "failed", attempts: 3, supportReport: { recoveryState: "payment_recorded" } });
});

it("bounds a stuck local acknowledgment and aborts only its diagnostic transaction", async () => {
  jest.useFakeTimers(); update.mockImplementationOnce(() => new Promise(() => {}));
  const result = reportSyncIssue("site", "queue");
  await jest.advanceTimersByTimeAsync(8_000);
  expect(await result).toBe("not_cleared");
  expect(abort).toHaveBeenCalledTimes(1); expect(row).toBe(original);
});