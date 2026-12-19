import { provision, receiptUrl, centsFor, linkParams } from '../../scripts/stripe-direct-licenses.cjs';
import terms from '../../config/lifetime-license-terms.json';

const options = { account: 'acct_test', mode: 'test', apply: true };
const env = { DIRECT_LICENSE_APP_ORIGIN: 'https://app.example.test', STRIPE_ENGINE_LIFETIME_USD_CENTS: '5000', STRIPE_FOUNDRY_LIFETIME_USD_CENTS: '10000' };
function fixture() {
  const products = new Map(), prices = new Map(), links = [];
  return { accounts: { retrieve: jest.fn(async () => ({ id: options.account })) },
    products: { retrieve: jest.fn(async id => { if (products.has(id)) return products.get(id);
      throw Object.assign(new Error('missing'), { code: 'resource_missing', statusCode: 404 }); }),
    create: jest.fn(async p => { const result = { ...p, active: true, livemode: false }; products.set(p.id, result); return result; }) },
    prices: { list: jest.fn(async f => ({ data: prices.has(f.lookup_keys[0]) ? [prices.get(f.lookup_keys[0])] : [] })),
      create: jest.fn(async p => { const result = { ...p, active: true, livemode: false, id: `price_${prices.size}`, type: p.recurring ? 'recurring' : 'one_time',
        recurring: p.recurring ? { ...p.recurring, interval_count: 1, usage_type: 'licensed' } : null };
        prices.set(p.lookup_key, result); return result; }) },
    paymentLinks: { list: () => links, create: jest.fn(async p => { const link = { ...p, id: `plink_${links.length}`, active: true, livemode: false };
      links.push(link); return link; }), listLineItems: async id => ({ data: links.find(l => l.id === id).line_items.map(l => ({ quantity: l.quantity, price: { id: l.price } })) }) },
  };
}

test('creates three products but never invents a lifetime price or publishes a link by default', async () => {
  const s = fixture(); await provision(s, {}, options, false, jest.fn()); await provision(s, {}, options, false, jest.fn());
  expect(s.products.create).toHaveBeenCalledTimes(3); expect(s.prices.create).toHaveBeenCalledTimes(1);
  expect(s.prices.create.mock.calls[0][0]).toMatchObject({ product: 'prod_makinari_credits_monthly', unit_amount: 1000, recurring: { interval: 'month' } });
  expect(s.paymentLinks.create).not.toHaveBeenCalled();
});
test('rejects wrong account or incompatible existing product before writing', async () => {
  const s = fixture(); await expect(provision(s, {}, { ...options, account: 'acct_other' })).rejects.toThrow('account');
  s.products.retrieve.mockResolvedValueOnce({ active: true });
  await expect(provision(s, {}, options)).rejects.toThrow('Incompatible Product'); expect(s.products.create).not.toHaveBeenCalled();
});
test('previews without writes; explicitly configured links are stable across repeated runs', async () => {
  const s = fixture(); await provision(s, env, { ...options, apply: false }, true, jest.fn());
  expect(s.products.create).not.toHaveBeenCalled(); expect(s.paymentLinks.create).not.toHaveBeenCalled();
  await provision(s, env, options, true, jest.fn()); await provision(s, env, options, true, jest.fn());
  expect(s.paymentLinks.create).toHaveBeenCalledTimes(3);
  expect(s.paymentLinks.create.mock.calls[0][0]).toMatchObject({ payment_intent_data: { metadata: { sku: 'engine_lifetime', type: 'direct_license' } } });
  expect(s.paymentLinks.create.mock.calls[2][0]).toMatchObject({ subscription_data: { metadata: { sku: 'credits_monthly', type: 'direct_license' } },
    after_completion: { redirect: { url: 'https://app.example.test/licenses/success?session_id={CHECKOUT_SESSION_ID}' } } });
});

test.each([['engine_lifetime', 20], ['foundry_lifetime', 100]])('%s discloses the promotion and requires linked terms before payment', async (sku, credits) => {
  const s = fixture();
  await provision(s, env, options, true, jest.fn());
  const product = await s.products.retrieve(`prod_makinari_${sku}`);
  const link = s.paymentLinks.list().find(l => l.metadata.sku === sku);
  const summary = `${credits} promotional credits per month for the first 12 consecutive months from first activation`;
  expect(product.description).toContain(summary);
  expect(link.custom_text.submit.message).toContain(summary);
  expect(link.custom_text.submit.message).toContain('Unused credits expire each month');
  expect(link.custom_text.submit.message).toContain('Moving sites does not restart');
  expect(link.custom_text.submit.message).toContain('Uncodie Corp may extend');
  expect(link.custom_text.submit.message).toContain('commercial life of the product');
  expect(link.custom_text.submit.message.length).toBeLessThanOrEqual(1200);
  expect(link.consent_collection).toEqual({ terms_of_service: 'required' });
  expect(link.custom_text.terms_of_service_acceptance.message).toBe(`I agree to the [Lifetime License Agreement, version ${terms.version}](${terms.url}).`);
  expect(link.metadata.lifetime_terms_version).toBe(terms.version);
  expect(link.payment_intent_data.metadata.lifetime_terms_version).toBe(terms.version);
});

test('Credits Monthly keeps its original submit message, metadata and purchase terms', () => {
  const link = linkParams('credits_monthly', 'price_monthly', 'https://example.test');
  expect(link.custom_text).toEqual({ submit: { message: 'Use the email you will sign in with. After payment, open Licenses to activate on one site you manage.' } });
  expect(link).not.toHaveProperty('consent_collection');
  expect(link.metadata).toEqual({ sku: 'credits_monthly', type: 'direct_license' });
  expect(link.subscription_data.metadata).toEqual(link.metadata);
});

test.each([
  ['no checkout consent', l => { delete l.consent_collection; }],
  ['optional checkbox', l => { l.consent_collection.terms_of_service = 'none'; }],
  ['wrong agreement URL', l => { l.custom_text.terms_of_service_acceptance.message = l.custom_text.terms_of_service_acceptance.message.replace(terms.url, 'https://example.test'); }],
  ['missing promotion disclosure', l => { l.custom_text.submit.message = 'Open Licenses after payment.'; }],
  ['missing link revision', l => { l.metadata = { ...l.metadata, lifetime_terms_version: undefined }; }],
  ['stale downstream revision', l => { l.payment_intent_data.metadata = { ...l.payment_intent_data.metadata, lifetime_terms_version: 'old' }; }],
])('refuses a lifetime link with %s before any new writes', async (_, change) => {
  const s = fixture();
  await provision(s, { ...env, STRIPE_FOUNDRY_LIFETIME_USD_CENTS: '' }, options, true, jest.fn());
  change(s.paymentLinks.list().find(l => l.metadata.sku === 'engine_lifetime'));
  jest.clearAllMocks();
  const log = jest.fn();
  await expect(provision(s, env, options, true, log)).rejects.toThrow('lacks the current lifetime terms');
  expect(log).not.toHaveBeenCalled();
  expect(s.products.create).not.toHaveBeenCalled();
  expect(s.prices.create).not.toHaveBeenCalled();
  expect(s.paymentLinks.create).not.toHaveBeenCalled();
});

test('does not publish a new lifetime link for an existing product that advertises indefinite monthly credits', async () => {
  const s = fixture();
  await provision(s, env, options, false, jest.fn());
  const product = await s.products.retrieve('prod_makinari_engine_lifetime');
  product.description = 'Includes 20 monthly plan credits.';
  await expect(provision(s, env, options, true, jest.fn())).rejects.toThrow('outdated lifetime Product description');
  expect(s.paymentLinks.create).not.toHaveBeenCalled();
});
test('rejects unsafe redirect, invalid operator amounts, and quantities never come from the browser', () => {
  expect(() => receiptUrl({ DIRECT_LICENSE_APP_ORIGIN: 'https://example.test/path' }, true)).toThrow();
  expect(() => receiptUrl({ DIRECT_LICENSE_APP_ORIGIN: 'http://localhost:3000' }, true)).toThrow();
  expect(() => centsFor('engine_lifetime', { STRIPE_ENGINE_LIFETIME_USD_CENTS: 'FREE' })).toThrow();
  expect(linkParams('credits_monthly', 'price_1', 'https://example.test').line_items).toEqual([{ price: 'price_1', quantity: 1 }]);
});