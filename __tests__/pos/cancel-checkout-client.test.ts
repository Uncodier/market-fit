import { cancelPosCheckout } from "@/app/pos/local/cancel-checkout";
import { getPosDb } from "@/app/pos/local/db";
import { applyPosCheckoutRecovery } from "@/app/pos/local/checkout-recovery";
import { isPosPermissionCurrent } from "@/app/pos/local/location-permission-state";
import { requirePosRemotePermission } from "@/app/pos/local/remote-permission";
import { refreshPosSyncCounts } from "@/app/pos/local/sync-engine";
jest.mock("@/app/pos/local/db", () => ({ getPosDb: jest.fn() }));
jest.mock("@/app/pos/local/checkout-recovery", () => ({ applyPosCheckoutRecovery: jest.fn() }));
jest.mock("@/app/pos/local/remote-permission", () => ({
  requirePosRemotePermission: jest.fn(() => ({ siteId: "site", userId: "actor" })), assertPosRemotePermission: jest.fn(),
}));
jest.mock("@/app/pos/local/location-permission-state", () => ({ isPosPermissionCurrent: jest.fn(() => true) }));
jest.mock("@/app/pos/local/sync-engine", () => ({ refreshPosSyncCounts: jest.fn() }));
const row = { id: "row", siteId: "site", kind: "checkout", status: "failed", clientMutationId: "original",
  payload: { kind: "checkout", data: { userId: "actor", siteId: "site", clientMutationId: "original" } } };
const get = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  get.mockResolvedValue(row);
  jest.mocked(getPosDb).mockReturnValue({ outbox: { get } } as unknown as ReturnType<typeof getPosDb>);
  jest.mocked(isPosPermissionCurrent).mockReturnValue(true);
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ data: { state: "rejected", message: "Operation cancelled" } }) } as Response);
});
it("keeps identity and applies only confirmed server rejection", async () => {
  await cancelPosCheckout("site", "row", " Mistake ");
  expect(fetch).toHaveBeenCalledWith("/api/pos/checkout-cancel", expect.objectContaining({
    body: JSON.stringify({ siteId: "site", clientMutationId: "original", reason: "Mistake" }),
  }));
  expect(applyPosCheckoutRecovery).toHaveBeenCalledWith(row, { state: "rejected", message: "Operation cancelled" });
});
it.each([409, 500])("never unlocks local payments on HTTP %s", async (status) => {
  jest.mocked(fetch).mockResolvedValue({ ok: false, status, json: async () => ({ error: "private failure" }) } as Response);
  await expect(cancelPosCheckout("site", "row", "Mistake")).rejects.toThrow(/Cancellation/);
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});
it.each(["not_found", "writes_started", "completed", "review_required"])("never treats a legacy %s refusal as proof", async cancellationState => {
  jest.mocked(fetch).mockResolvedValue({ ok: false, status: 409, json: async () => ({ cancellationState }) } as Response);
  await expect(cancelPosCheckout("site", "row", "Mistake")).rejects.toThrow('Cancellation could not be confirmed');
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});
const links = { orderId: '11111111-1111-4111-8111-111111111111', saleId: '22222222-2222-4222-8222-222222222222' };
const completed = { state: 'completed', ...links, result: { success: true, ...links, orderNumber: 'A5', inventoryReviewRequired: true } };
it.each([completed, { state: 'payment_recorded', ...links }, { state: 'processing' }, { state: 'not_found' },
  { state: 'review_required' }])('applies the actual $state outcome, never a local rejection or a second checkout', async outcome => {
  const data = { ...outcome, message: 'Do not collect again.' };
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ data }) } as Response);
  await expect(cancelPosCheckout('site', 'row', 'Mistake')).resolves.toEqual(data);
  expect(applyPosCheckoutRecovery).toHaveBeenCalledWith(row, data);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('rejects completion linked to another queued order', async () => {
  get.mockResolvedValue({ ...row, recoveryOrderId: 'different' });
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ data: { ...completed, message: 'Recovered' } }) } as Response);
  await expect(cancelPosCheckout('site', 'row', 'Mistake')).rejects.toThrow('Order references changed');
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});
it.each([{ siteId: "other" }, { status: "synced" }, { recoveryState: "payment_recorded" }, { recoverySaleId: "sale" },
  { payload: { kind: "checkout", data: { ...row.payload.data, clientMutationId: "changed" } } },
  { payload: { kind: "checkout", data: { ...row.payload.data, userId: "other" } } }])(
  "rejects changed ownership or completed operation %j", async (patch) => {
    get.mockResolvedValue({ ...row, ...patch });
    await expect(cancelPosCheckout("site", "row", "Mistake")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
it("ignores the response after access revocation", async () => {
  jest.mocked(isPosPermissionCurrent).mockReturnValue(false);
  await expect(cancelPosCheckout("site", "row", "Mistake")).rejects.toThrow("POS access changed");
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});

it('sends original snapshot evidence for a device-stamped existing-order payment, never the current cart', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const data = { userId: id, siteId: id, clientMutationId: 'original', fulfillment: 'pickup', intent: 'pay', source: 'pos',
    existingOrderId: id, registerSessionId: id, expectedOrderVersion: 'snapshot', originLocationId: id,
    lines: [{ catalogItemId: id, quantity: 1 }], payments: [{ method: 'cash', amount: 10, paymentId: id }],
    posOperationIdentity: { version: 1, deviceId: id, createdAt: '2026-12-17T00:00:00Z' } };
  jest.mocked(requirePosRemotePermission).mockReturnValueOnce({ siteId: id, userId: id } as never);
  get.mockResolvedValue({ ...row, siteId: id, payload: { kind: 'checkout', data: { ...data, localLeadId: null } } });
  jest.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ data: { state: 'rejected', orderId: id, message: 'Cancelled' } }) } as Response);
  await cancelPosCheckout(id, 'row', 'Mistake');
  const request = jest.mocked(fetch).mock.calls[0][1]!;
  expect(JSON.parse(String(request.body))).toEqual({ siteId: id, clientMutationId: 'original', reason: 'Mistake', originalCheckout: data });
});
it.each([false, true])('uses the complete stamped new cart or only stable receipts with a local dependency: %s', async local => {
  const id = links.orderId;
  const payments = [{ method: 'cash', amount: 10, paymentId: links.saleId }];
  const data = { userId: id, siteId: id, clientMutationId: 'original', fulfillment: 'pickup', intent: 'complete', source: 'pos',
    originLocationId: id, registerSessionId: id, lines: [{ catalogItemId: id, quantity: 1 }], payments,
    posOperationIdentity: { version: 1, deviceId: id, createdAt: '2026-12-17T00:00:00Z' } };
  jest.mocked(requirePosRemotePermission).mockReturnValueOnce({ siteId: id, userId: id } as never);
  get.mockResolvedValue({ ...row, siteId: id, payload: { kind: 'checkout', data: { ...data, localLeadId: local ? 'temporary' : null } } });
  await cancelPosCheckout(id, 'row', 'Mistake');
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toEqual({
    siteId: id, clientMutationId: 'original', reason: 'Mistake',
    ...(local ? { receipts: { registerSessionId: id, payments } } : { originalCheckout: data }),
  });
});
it.each([true, false])('only uses original mappings from the same site when rebuilding an unpaid send: %s', async valid => {
  const id = links.orderId;
  const data = { userId: id, siteId: id, clientMutationId: 'original', fulfillment: 'pickup', intent: 'send', source: 'pos',
    originLocationId: id, lines: [{ catalogItemId: id, quantity: 1 }], payments: [],
    posOperationIdentity: { version: 1, deviceId: id, createdAt: '2026-12-17T00:00:00Z' } };
  const original = { ...data, localLeadId: 'local_customer', existingOrderId: 'local_cart' };
  jest.mocked(requirePosRemotePermission).mockReturnValueOnce({ siteId: id, userId: id } as never);
  get.mockResolvedValue({ ...row, siteId: id, payload: { kind: 'checkout', data: original } });
  jest.mocked(getPosDb).mockReturnValue({ outbox: { get }, idMaps: { get: async (localId: string) => ({
    localId, siteId: valid ? id : 'other', kind: localId === 'local_customer' ? 'lead' : 'order', serverId: id,
  }) } } as never);
  jest.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ data: { state: 'review_required', message: 'Review' } }) } as Response);
  await cancelPosCheckout(id, 'row', 'Mistake');
  expect(JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body))).toEqual({
    siteId: id, clientMutationId: 'original', reason: 'Mistake',
    ...(valid && { originalCheckout: { ...data, leadId: id, existingOrderId: id } }),
  });
  expect(original.existingOrderId).toBe('local_cart');
});

it('never downgrades an order cancellation to clearing a payment', async () => {
  await expect(cancelPosCheckout('site', 'row', 'Wrong order', true)).rejects.toThrow('Cannot verify');
  expect(fetch).not.toHaveBeenCalled();
  const id = links.orderId;
  const data = { userId: id, siteId: id, clientMutationId: 'original', fulfillment: 'pickup', intent: 'send', source: 'pos',
    lines: [{ catalogItemId: id, quantity: 1 }], payments: [],
    posOperationIdentity: { version: 1, deviceId: id, createdAt: '2026-12-17T00:00:00Z' } };
  jest.mocked(requirePosRemotePermission).mockReturnValueOnce({ siteId: id, userId: id } as never);
  get.mockResolvedValue({ ...row, siteId: id, payload: { kind: 'checkout', data } });
  await expect(cancelPosCheckout(id, 'row', 'Wrong order', true)).rejects.toThrow('Cancellation could not be confirmed');
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});

it("requires a reason and rejects malformed success", async () => {
  await expect(cancelPosCheckout("site", "row", " ")).rejects.toThrow("reason");
  expect(fetch).not.toHaveBeenCalled();
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ data: { state: "completed" } }) } as Response);
  await expect(cancelPosCheckout("site", "row", "Mistake")).rejects.toThrow();
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});

it('returns confirmed cancellation without waiting on a stalled refresh of the unrelated queue', async () => {
  jest.mocked(refreshPosSyncCounts).mockReturnValueOnce(new Promise(() => {}));
  await expect(cancelPosCheckout('site', 'row', 'Wrong tender')).resolves.toMatchObject({ state: 'rejected' });
  expect(applyPosCheckoutRecovery).toHaveBeenCalledTimes(1);
});

it('preserves the row and an actionable error on unexpected response bodies or a lost transport', async () => {
  for (const value of [null, {data: {state: 'rejected', message: 'ambiguous', saleId: links.saleId}},
    { data: { ...completed, message: 'missing IDs', result: { success: true } } },
    { data: { ...completed, message: 'wrong ID', orderId: links.saleId } },
    { data: { ...completed, message: 'ambiguous', state: 'rejected', saleId: null } },
    { error: 'Failure', data: { state: 'rejected', message: 'ambiguous' } }]) {
    jest.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => value } as Response);
    await expect(cancelPosCheckout('site', 'row', 'Mistake')).rejects.toThrow('Cancellation could not be confirmed');
  }
  jest.mocked(fetch).mockRejectedValueOnce(new TypeError('private transport error'));
  await expect(cancelPosCheckout('site', 'row', 'Mistake')).rejects.toThrow('Cancellation could not be confirmed');
  expect(applyPosCheckoutRecovery).not.toHaveBeenCalled();
});