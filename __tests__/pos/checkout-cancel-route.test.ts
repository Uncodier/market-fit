/** @jest-environment node */
import { POST } from '@/app/api/pos/checkout-cancel/route';
import { POST as reconcile } from '@/app/api/pos/checkout-reconcile/route';
import { cancelPosCheckout } from '@/app/pos/checkout-cancel-boundary';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { lookupCurrentUserSiteRole } from '@/lib/auth/site-role-lookup';
import { canAccessUnscopedSite } from '@/lib/permissions/location-boundary';
import { ids } from '../security/isolated-postgres';
import { posCheckoutFingerprint } from '@/app/pos/checkout-attempt-server';
import { posOrderVersion } from '@/app/pos/order-version';
import { bumpCacheEpoch } from '@/lib/redis/json-cache';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/redis/json-cache', () => ({ bumpCacheEpoch: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }));
jest.mock('@/lib/auth/site-role-lookup', () => ({
  lookupCurrentUserSiteRole: jest.fn(), SiteRoleLookupError: class extends Error {},
}));
jest.mock('@/lib/permissions/location-boundary', () => ({ canAccessUnscopedSite: jest.fn() }));

const getUser = jest.fn();
const rpc = jest.fn();
const input = { siteId: ids.site, clientMutationId: 'original-checkout', reason: ' Customer changed their mind. ' };
const headers = { Host: 'localhost:3000', Origin: 'http://localhost:3000', 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' };
const request = (body: unknown = input, overrides: Record<string, string> = {}) => new Request(
  'http://0.0.0.0:3000/api/pos/checkout-cancel', {
    method: 'POST', headers: { ...headers, ...overrides }, body: JSON.stringify(body),
  },
);
const noService = () => {
  expect(createServiceClient).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser } } as never);
  getUser.mockResolvedValue({ data: { user: { id: ids.owner } }, error: null });
  jest.mocked(lookupCurrentUserSiteRole).mockResolvedValue('owner');
  jest.mocked(canAccessUnscopedSite).mockResolvedValue(true);
  jest.mocked(createServiceClient).mockResolvedValue({ rpc } as never);
  rpc.mockResolvedValue({ data: { state: 'rejected', orderId: null, saleId: null }, error: null });
});

it.each(['owner', 'admin', 'collaborator'])('authorizes %s before service access and returns the recovery contract', async role => {
  jest.mocked(lookupCurrentUserSiteRole).mockResolvedValue(role);
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: {
    state: 'rejected', orderId: null, saleId: null,
    message: expect.stringContaining('Operation cancelled'),
  } });
  expect(createClient).toHaveBeenCalledWith(true);
  expect(lookupCurrentUserSiteRole).toHaveBeenCalledWith(expect.anything(), ids.site);
  expect(canAccessUnscopedSite).toHaveBeenCalledWith(expect.anything(), ids.site);
  expect(createServiceClient).toHaveBeenCalledWith(true, { access: 'workspace' });
  expect(jest.mocked(canAccessUnscopedSite).mock.invocationCallOrder[0])
    .toBeLessThan(jest.mocked(createServiceClient).mock.invocationCallOrder[0]);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('pos_checkout_cancel_outcome', {
    p_site_id: ids.site, p_mutation_id: input.clientMutationId, p_actor_id: ids.owner, p_reason: input.reason,
    p_fingerprint: null, p_order_id: null, p_payments: [], p_location_id: null, p_register_id: null, p_atomic_payment: false,
  });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
});

it.each([null, 'marketing', 'viewer'])('denies absent membership or role %p', async role => {
  jest.mocked(lookupCurrentUserSiteRole).mockResolvedValue(role);
  expect((await POST(request())).status).toBe(403);
  noService();
});

it('requires an authenticated session', async () => {
  getUser.mockResolvedValue({ data: { user: null }, error: null });
  expect((await POST(request())).status).toBe(401);
  noService();
});

it('fails closed for a location-restricted actor', async () => {
  jest.mocked(canAccessUnscopedSite).mockResolvedValue(false);
  expect((await POST(request())).status).toBe(403);
  noService();
});

it.each([
  null, [], {}, { ...input, siteId: 'demo-site' }, { ...input, clientMutationId: '' },
  { ...input, clientMutationId: 'x'.repeat(129) }, { ...input, reason: '' },
  { ...input, reason: ' \n\t ' }, { ...input, reason: 'x'.repeat(501) },
  { ...input, reason: null }, { ...input, actorId: ids.foreign }, { ...input, ownerToken: ids.owner },
  { ...input, payments: [] }, { ...input, existingOrderId: ids.purchase },
])('strictly rejects malformed or additional input %p', async body => {
  expect((await POST(request(body))).status).toBe(400);
  expect(createClient).not.toHaveBeenCalled();
  noService();
});

it('accepts the exact length bounds without altering the reason', async () => {
  expect((await cancelPosCheckout({ ...input, clientMutationId: 'x', reason: 'a' })).status).toBe(200);
  expect((await cancelPosCheckout({ ...input, clientMutationId: 'x'.repeat(128), reason: 'a'.repeat(500) })).status).toBe(200);
});

it.each(['', 'null', 'https://attacker.invalid', 'http://sub.localhost', 'http://localhost:3001'])(
  'denies missing or foreign origin %p without trusting forwarding headers', async origin => {
    expect((await POST(request(input, { Origin: origin, 'X-Forwarded-Host': 'attacker.invalid' }))).status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
    noService();
  },
);
it.each(['same-site', 'cross-site', 'none'])('denies fetch site %s', async site => {
  expect((await POST(request(input, { 'Sec-Fetch-Site': site }))).status).toBe(403);
  noService();
});
it.each(['', 'text/plain', 'application/x-www-form-urlencoded'])('denies content type %p', async type => {
  expect((await POST(request(input, { 'Content-Type': type }))).status).toBe(415);
  noService();
});
it('accepts JSON parameters and absent fetch metadata for same-origin clients', async () => {
  const req = request(input, { 'Content-Type': 'Application/JSON; charset=utf-8' });
  req.headers.delete('sec-fetch-site');
  expect((await POST(req)).status).toBe(200);
});
it('rejects malformed JSON', async () => {
  expect((await POST(new Request('http://localhost/api/pos/checkout-cancel', {
    method: 'POST', headers, body: '{',
  }))).status).toBe(400);
  noService();
});
it.each<Record<string, string>>([{}, { 'Content-Length': '1048577' }, { 'Content-Length': '1' }])('bounds actual and declared body size %p', async extra => {
  const response = await POST(request({ ...input, reason: 'x'.repeat(1048577) }, extra));
  expect(response.status).toBe(413);
  expect(createClient).not.toHaveBeenCalled();
  noService();
});

const original = { siteId: ids.site, clientMutationId: input.clientMutationId, userId: ids.owner,
  source: 'pos' as const, existingOrderId: ids.purchase, fulfillment: 'pickup' as const, intent: 'pay' as const,
  expectedOrderVersion: 'original snapshot', registerSessionId: ids.admin, originLocationId: ids.site,
  lines: [{ catalogItemId: ids.site, quantity: 1 }], payments: [{ method: 'cash', amount: 15, paymentId: ids.owner }],
  posOperationIdentity: { version: 1 as const, deviceId: ids.owner, createdAt: '2026-12-17T00:00:00Z' } };

it('limits background reconciliation to the original authenticated cashier and server-derived evidence', async () => {
  for (const body of [{ ...original, cancelOrder: true }, { ...original, p_atomic_payment: true },
    { ...original, recoverReceivedCash: true }, { ...original, posOperationIdentity: null }]) {
    expect((await reconcile(request(body))).status).toBe(400);
  }
  expect((await reconcile(request(original, { Origin: 'https://other.invalid' }))).status).toBe(403);
  expect((await reconcile(request({ ...original, userId: ids.foreign }))).status).toBe(403);
  jest.mocked(canAccessUnscopedSite).mockResolvedValueOnce(false);
  expect((await reconcile(request(original))).status).toBe(403);
  noService();
  rpc.mockResolvedValue({ data: { state: 'rejected', orderId: ids.purchase, orderCancelled: true, saleId: null } });
  const response = await reconcile(request(original));
  expect(response.status).toBe(200);
  expect((await response.json()).data).toMatchObject({ state: 'rejected', orderCancelled: true });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('pos_reconcile_checkout', expect.objectContaining({
    p_site_id: ids.site, p_actor_id: ids.owner, p_fingerprint: posCheckoutFingerprint(original),
    p_order_id: original.existingOrderId, p_atomic_payment: true, p_payments: original.payments,
  }));
});

it('never accepts a different order, a missing order or an incomplete success from background repair', async () => {
  for (const data of [{ state: 'rejected', orderId: ids.foreign }, { state: 'rejected' }, { state: 'completed' }]) {
    rpc.mockResolvedValueOnce({ data });
    expect((await reconcile(request(original))).status).toBe(500);
  }
});

it('requires original evidence before authorizing a destructive order cancellation', async () => {
  expect((await POST(request({ ...input, cancelOrder: true }))).status).toBe(400);
  noService();
});

it.each(['match', 'changed', 'denied', 'wrong scope'])('verifies the original order under RLS before cancellation: %s', async scenario => {
  const order = { id: ids.purchase, site_id: ids.site, updated_at: '2026-12-17T00:00:00Z', status: 'pending', total: 15 };
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), single: jest.fn().mockResolvedValue({
    data: scenario === 'denied' ? null : order,
  }) };
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, from: () => query } as never);
  const originalCheckout = { ...original, expectedOrderVersion: posOrderVersion({ ...order, total: scenario === 'changed' ? 20 : 15 }) };
  rpc.mockResolvedValue({ data: scenario === 'changed' ? { state: 'review_required' } : {
    state: 'rejected', orderId: ids.purchase, saleId: null, ...(scenario !== 'wrong scope' && { orderCancelled: true }),
  } });
  const response = await POST(request({ ...input, originalCheckout, cancelOrder: true }));
  expect(query.eq).toHaveBeenCalledWith('site_id', ids.site);
  expect(query.eq).toHaveBeenCalledWith('id', ids.purchase);
  if (scenario === 'denied') { expect(response.status).toBe(403); noService(); return; }
  expect(rpc).toHaveBeenCalledWith('pos_cancel_order_and_payment', expect.objectContaining({
    p_actor_id: ids.owner, p_order_id: ids.purchase, p_expected_updated_at: scenario === 'changed' ? null : order.updated_at,
  }));
  expect(response.status).toBe(scenario === 'wrong scope' ? 500 : 200);
  if (scenario === 'match') {
    expect((await response.json()).data).toMatchObject({ state: 'rejected', orderCancelled: true });
    expect(bumpCacheEpoch).toHaveBeenCalledWith('order-data', ids.site);
  } else expect(bumpCacheEpoch).not.toHaveBeenCalled();
});

it('derives the atomic cancellation proof from the complete original checkout (including large snapshots)', async () => {
  const originalCheckout = { ...original, expectedOrderVersion: 'x'.repeat(40000) };
  rpc.mockResolvedValue({ data: { state: 'rejected', orderId: ids.purchase, saleId: null }, error: null });
  expect((await POST(request({ ...input, originalCheckout }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('pos_checkout_cancel_reviewed', {
    p_lines: [{ id: ids.site, quantity: 1 }],
    p_site_id: ids.site, p_actor_id: ids.owner, p_mutation_id: input.clientMutationId, p_reason: input.reason,
    p_fingerprint: posCheckoutFingerprint(originalCheckout), p_order_id: ids.purchase, p_payments: original.payments,
    p_location_id: ids.site, p_register_id: ids.admin, p_atomic_payment: true,
  });
});

it.each([false, true])('only checks cancelled orders for unpaid new carts (paid: %s)', async paid => {
  const originalCheckout = { ...original, existingOrderId: undefined, expectedOrderVersion: undefined,
    ...(paid ? {} : { intent: 'send' as const, payments: [], registerSessionId: undefined }) };
  expect((await POST(request({ ...input, originalCheckout }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith(paid ? 'pos_checkout_cancel_outcome' : 'pos_checkout_cancel_reviewed', expect.objectContaining({
    p_fingerprint: posCheckoutFingerprint(originalCheckout), p_order_id: null, p_atomic_payment: false,
  }));
});

it.each([{}, { siteId: ids.otherSite }, { clientMutationId: 'other' }, { paymentMethod: 'cash' },
  { recoverReceivedCash: true }, { posOperationIdentity: undefined }, { customerEmail: 'buyer@example.org', customerName: 'Buyer' },
  { existingReservationId: ids.purchase }, { localLeadId: 'temporary' }, { quotationId: ids.site }, { payments: [] },
  { lines: [{ ...original.lines[0], reservationStart: '2026-12-17T16:00:00Z' }] },
])('does not send a foreign, unstamped, or potentially side-effecting payload to precommit cancellation: %p', async patch => {
  const originalCheckout = Object.keys(patch).length ? { ...original, ...patch } : {};
  expect((await POST(request({ ...input, originalCheckout }))).status).toBe(400);
  noService();
});

it('compares the exact line and modifier identities for a partially saved unpaid send', async () => {
  const originalCheckout = { ...original, existingOrderId: undefined, expectedOrderVersion: undefined,
    intent: 'send', payments: [], registerSessionId: undefined, lines: [{ ...original.lines[0], quantity: 2,
      clientLineKey: ids.item, modifiers: [{ catalogItemId: ids.admin, quantity: 3 }] }] };
  expect((await POST(request({ ...input, originalCheckout }))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('pos_checkout_cancel_reviewed', expect.objectContaining({
    p_order_id: null, p_atomic_payment: false, p_lines: [
      { key: ids.item, id: ids.site, quantity: 2 },
      { key: `${ids.item}:mod:g:${ids.admin}`, id: ids.admin, quantity: 6 },
    ],
  }));
});

it('requires session ownership for original payload evidence', async () => {
  expect((await POST(request({ ...input, originalCheckout: { ...original, userId: ids.foreign } }))).status).toBe(403);
  noService();
});

it.each(['not_found', 'processing', 'review_required'])(
  'returns protected outcome for %s, never a successful cancellation', async state => {
    rpc.mockResolvedValue({ data: { state }, error: null });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { state, message: expect.stringContaining('Do not collect again') } });
  },
);

const links = { orderId: ids.purchase, saleId: ids.item };
it.each([{ state: 'completed', ...links, result: { success: true, ...links, inventoryReviewRequired: true } },
  { state: 'payment_recorded', ...links }])('returns verified $state instead of a cancellation', async data => {
  rpc.mockResolvedValue({ data, error: null });
  const receipts = { registerSessionId: ids.admin, existingOrderId: ids.purchase, payments: original.payments };
  const response = await POST(request({ ...input, receipts }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: { ...data, message: expect.stringContaining('Do not collect again') } });
  expect(rpc).toHaveBeenCalledWith('pos_checkout_cancel_outcome', expect.objectContaining({
    p_actor_id: ids.owner, p_fingerprint: null, p_atomic_payment: false, p_payments: original.payments,
  }));
});
it.each([{ data: { state: 'identity_conflict' } }, { error: { code: '42501', message: 'private SQL' } }])(
  'denies a foreign actor or revoked database permission', async outcome => {
    rpc.mockResolvedValue(outcome);
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Forbidden checkout cancellation.' });
  },
);
it.each([{ data: null }, { data: { state: 'cancelled' } }, { data: { state: 'completed' } },
  { data: { state: 'payment_recorded' } }, { data: { state: 'rejected', ...links } },
  { data: { state: 'completed', ...links, result: { success: true, ...links, orderId: ids.site } } },
  { error: { code: 'PGRST202', message: 'private SQL' } }])(
  'fails closed on unavailable RPC or invalid output', async outcome => {
    rpc.mockResolvedValue(outcome);
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: expect.stringContaining('Unable to confirm') });
  },
);
it('treats a lost response as ambiguous and permits an explicit idempotent retry', async () => {
  rpc.mockRejectedValueOnce(new Error('private transport error'));
  expect((await POST(request())).status).toBe(500);
  expect((await POST(request())).status).toBe(200);
  expect((await POST(request({ ...input, reason: 'Different reason on retry' }))).status).toBe(200);
});