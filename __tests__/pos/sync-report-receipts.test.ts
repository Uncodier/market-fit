import type { PosSyncErrorReport } from "@/app/pos/sync-error-report";

jest.mock("@/app/pos/actions/report-sync-error", () => ({ reportPosSyncError: jest.fn() }));

const incident: PosSyncErrorReport = {
  siteId: "11111111-1111-4111-8111-111111111111", operation: "orders", stage: "download", error: "private error",
};

async function openPos() {
  jest.resetModules();
  const errors = await import("@/app/pos/local/sync-errors");
  const send = jest.mocked((await import("@/app/pos/actions/report-sync-error")).reportPosSyncError);
  send.mockResolvedValue({ ok: true });
  return { ...errors, send };
}

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
});

it("remembers confirmed reads across reloads without storing raw data, hiding errors or merging sites", async () => {
  const first = await openPos();
  first.recordPosSyncError("orders", incident);
  await Promise.resolve();
  expect(first.send).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(localStorage)).not.toContain(incident.siteId);
  expect(JSON.stringify(localStorage)).not.toContain(incident.error);

  const next = await openPos();
  next.recordPosSyncError("orders", incident);
  expect(next.getPosSyncError(incident.siteId)).toBe(incident.error);
  expect(next.send).not.toHaveBeenCalled();
  next.recordPosSyncError("orders", { ...incident, siteId: "22222222-2222-4222-8222-222222222222" });
  next.recordPosSyncError("orders", { ...incident, stage: "save" });
  expect(next.send).toHaveBeenCalledTimes(2);
});

it("retires a recovered read even if the previous report finishes late", async () => {
  const first = await openPos();
  first.recordPosSyncError("orders", incident);
  first.clearPosSyncError(incident.siteId, "orders");
  await Promise.resolve();
  const next = await openPos();
  next.recordPosSyncError("orders", incident);
  expect(next.send).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  next.clearPosSyncError(incident.siteId, "orders");
  next.recordPosSyncError("orders", incident);
  expect(next.send).toHaveBeenCalledTimes(2);
});

it("does not persist a rate-limited attempt or let unavailable storage break sync", async () => {
  const first = await openPos();
  first.send.mockResolvedValueOnce({ error: "rate limited" });
  first.recordPosSyncError("orders", incident);
  await Promise.resolve();
  expect(localStorage.length).toBe(0);
  const next = await openPos();
  jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
  next.recordPosSyncError("orders", incident);
  await Promise.resolve();
  next.recordPosSyncError("orders", incident);
  expect(next.send).toHaveBeenCalledTimes(1);
  next.clearPosSyncError(incident.siteId, "orders");
  expect(next.getPosSyncError(incident.siteId)).toBeNull();
});