// Catalog only. Never create a reusable link for limited inventory.
const { parseOptions, validateKey, safeError } = require('./stripe-annual-prices.cjs');
const { plans, stages } = require('../config/lifetime-launch.json');
const { version } = require('../config/lifetime-license-terms.json');
const assert = require('node:assert/strict');

async function provision(stripe, options) {
  const { mode, apply, account, confirmLive } = options;
  const live = mode === 'live';
  assert((live || mode === 'test') && (!live || !apply || confirmLive));
  assert.equal((await stripe.accounts.retrieve()).id, account);
  const products = [], prices = [];
  for (const [plan, { name, sku, credits }] of Object.entries(plans)) {
    const id = `prod_makinari_${sku}`;
    const metadata = { type: 'direct_license', sku };
    const request = { id, name: `Makinari ${name} Lifetime`, metadata,
      description: `One site at a time. ${credits} promotional credits per month for the first 12 consecutive months from first activation. Unused credits expire monthly.` };
    let product;
    try { product = await stripe.products.retrieve(id); }
    catch (error) { if (error.code !== 'resource_missing') throw error; }
    const valid = p => p.id === id && p.active && p.livemode === live && p.metadata?.sku === sku &&
      p.metadata.type === 'direct_license' && (!live || p.name === request.name);
    if (product) assert(valid(product));
    products.push({ product, request, valid });
    for (const stage of stages) {
      const lookup = `${plan}_${stage.key}`;
      const page = await stripe.prices.list({ lookup_keys: [lookup], limit: 2 });
      assert(!page.has_more && page.data.length <= 1);
      const [price] = page.data;
      const params = { product: id, lookup_key: lookup, nickname: `${name} · ${stage.name}`,
        currency: 'usd', unit_amount: stage[plan], metadata: { ...metadata, stage: stage.key, lifetime_terms_version: version } };
      const compatible = p => p.product === id && p.active && p.livemode === live && p.currency === 'usd' &&
        p.lookup_key === lookup && p.unit_amount === stage[plan] && p.type === 'one_time' &&
        p.billing_scheme === 'per_unit' && !p.transform_quantity && !p.custom_unit_amount &&
        Object.entries(params.metadata).every(([key, value]) => p.metadata?.[key] === value);
      if (price) assert(compatible(price));
      prices.push({ price, params, compatible });
    }
  }
  // Do not mutate anything until every existing target has passed preflight.
  for (const { product, request, valid } of products) {
    if (!product && apply) assert(valid(await stripe.products.create(request, { idempotencyKey: `launch-v1-${request.id}` })));
  }
  const ids = {};
  for (const { price, params, compatible } of prices) {
    const result = price || (apply && await stripe.prices.create(params, { idempotencyKey: `launch-v1-${params.lookup_key}` }));
    if (result) assert(compatible(result));
    ids[params.lookup_key] = result?.id || null;
  }
  return { mode, existingProducts: products.filter(p => p.product).length, existingPrices: prices.filter(p => p.price).length, ids };
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const stripe = new (require('stripe'))(validateKey(process.env, options.mode), {
    apiVersion: '2025-05-28.basil', timeout: 10000, maxNetworkRetries: 1,
  });
  console.log(JSON.stringify(await provision(stripe, options)));
}
module.exports = { provision };
if (require.main === module) main().catch(error => { console.error(safeError(error)); process.exitCode = 1; });