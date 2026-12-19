// Operator-only. Never create catalog objects as a side effect of page loads.
const { createHash } = require('node:crypto');
const { parseOptions, validateKey, safeError } = require('./stripe-annual-prices.cjs');
const lifetimeTerms = require('../config/lifetime-license-terms.json');

const lifetimeCredits = { engine_lifetime: 20, foundry_lifetime: 100 };
const promotionSummary = sku => `${lifetimeCredits[sku]} promotional credits per month for the first 12 consecutive months from first activation.`;
const catalog = [
  ['engine_lifetime', 'Makinari Engine Lifetime', `Lifetime Engine for one site at a time. ${promotionSummary('engine_lifetime')}`],
  ['foundry_lifetime', 'Makinari Foundry Lifetime', `Lifetime Foundry for one site at a time. ${promotionSummary('foundry_lifetime')}`],
  ['credits_monthly', 'Makinari Credits Monthly', '50 non-rollover plan credits per paid month for one site. Web channel only included.'],
];
class CatalogError extends Error {}
const check = (condition, message) => { if (!condition) throw new CatalogError(message); };
const metadataFor = sku => ({ type: 'direct_license', sku });
const key = (method, object) => ({ idempotencyKey: `makinari-license-v1-${method}-${createHash('sha256').update(JSON.stringify(object)).digest('hex')}` });

function centsFor(sku, env) {
  if (sku === 'credits_monthly') return 1000;
  const name = `STRIPE_${sku.toUpperCase()}_USD_CENTS`;
  const raw = env[name];
  if (raw === undefined || raw === '') return null; // Product only; never invent a price.
  check(/^[1-9][0-9]{1,7}$/.test(raw) && Number(raw) >= 50, `${name} must be whole USD cents, between 50 and 99999999.`);
  return Number(raw);
}

function receiptUrl(env, live) {
  const origin = env.DIRECT_LICENSE_APP_ORIGIN;
  let url;
  try { url = new URL(origin); } catch { throw new CatalogError('Set DIRECT_LICENSE_APP_ORIGIN before provisioning links.'); }
  check(url.origin === origin && (url.protocol === 'https:' || (!live && url.origin === 'http://localhost:3000')),
    'DIRECT_LICENSE_APP_ORIGIN must be a trusted HTTPS origin (localhost:3000 allowed only in test).');
  return `${origin}/licenses/success?session_id={CHECKOUT_SESSION_ID}`;
}

function validProduct(obj, sku, live) {
  return obj?.id === `prod_makinari_${sku}` && obj.active === true && obj.livemode === live &&
    obj.metadata?.type === 'direct_license' && obj.metadata.sku === sku;
}
function validPrice(p, sku, live, cents, lookup) {
  return p?.product === `prod_makinari_${sku}` && p.livemode === live && p.active && p.currency === 'usd' &&
    p.unit_amount === cents && p.lookup_key === lookup && p.billing_scheme === 'per_unit' && !p.transform_quantity && !p.custom_unit_amount &&
    (sku === 'credits_monthly' ? p.type === 'recurring' && p.recurring?.interval === 'month' &&
      p.recurring.interval_count === 1 && p.recurring.usage_type === 'licensed' : p.type === 'one_time' && !p.recurring);
}

const activationInstructions = 'Use the email you will sign in with. After payment, open Licenses to activate on one site you manage.';
function lifetimeCheckoutText(sku) {
  const agreement = `[Lifetime License Agreement, version ${lifetimeTerms.version}](${lifetimeTerms.url})`;
  return {
    submit: { message: `${promotionSummary(sku)} Unused credits expire each month. They cannot be transferred or exchanged for cash. ` +
      'Moving sites does not restart the period. Only Uncodie Corp may extend the promotion. ' +
      'Your licensed features continue for the commercial life of the product. After the promotion, buy credits or use your own compatible provider where supported. ' +
      activationInstructions },
    terms_of_service_acceptance: { message: `I agree to the ${agreement}.` },
  };
}

/** @returns {import('stripe').Stripe.PaymentLinkCreateParams} */
function linkParams(sku, price, url) {
  const lifetime = Object.hasOwn(lifetimeCredits, sku);
  const metadata = { ...metadataFor(sku), ...(lifetime && { lifetime_terms_version: lifetimeTerms.version }) };
  return { metadata, currency: 'usd', line_items: [{ price, quantity: 1 }], payment_method_types: ['card'],
    allow_promotion_codes: false, after_completion: { type: 'redirect', redirect: { url } },
    ...(lifetime && { consent_collection: { terms_of_service: 'required' } }),
    custom_text: lifetime ? lifetimeCheckoutText(sku) : { submit: { message: activationInstructions } },
    ...(sku === 'credits_monthly' ? { subscription_data: { metadata } } : { customer_creation: 'always', payment_intent_data: { metadata } }) };
}

async function validateLink(stripe, link, entry, url, live) {
  const downstream = entry.sku === 'credits_monthly' ? link.subscription_data : link.payment_intent_data;
  check(link.active && link.livemode === live && link.metadata?.type === 'direct_license' && link.metadata?.sku === entry.sku &&
    downstream?.metadata?.type === 'direct_license' && downstream.metadata.sku === entry.sku &&
    link.after_completion?.redirect?.url === url && !link.allow_promotion_codes && !link.automatic_tax?.enabled &&
    !link.subscription_data?.trial_period_days && !link.transfer_data && !link.on_behalf_of &&
    link.payment_method_types?.length === 1 && link.payment_method_types[0] === 'card', `Incompatible Payment Link for ${entry.sku}.`);
  if (Object.hasOwn(lifetimeCredits, entry.sku)) {
    const expected = lifetimeCheckoutText(entry.sku);
    check(link.consent_collection?.terms_of_service === 'required' &&
      link.custom_text?.terms_of_service_acceptance?.message === expected.terms_of_service_acceptance.message &&
      link.custom_text?.submit?.message === expected.submit.message &&
      link.metadata.lifetime_terms_version === lifetimeTerms.version && downstream.metadata.lifetime_terms_version === lifetimeTerms.version,
      `Payment Link for ${entry.sku} lacks the current lifetime terms. Review and retire the stale link before provisioning a replacement.`);
  }
  const lines = await stripe.paymentLinks.listLineItems(link.id, { limit: 2 });
  check(!lines.has_more && lines.data.length === 1 && lines.data[0].quantity === 1 && lines.data[0].price?.id === entry.price?.id,
    `Payment Link items do not match ${entry.sku}.`);
}

async function provision(stripe, env, options, withLinks = false, log = console.log) {
  const live = options.mode === 'live';
  const url = withLinks ? receiptUrl(env, live) : null;
  check((await stripe.accounts.retrieve()).id === options.account, 'Stripe account does not match the expected account.');
  const entries = [];
  for (const [sku, name, description] of catalog) {
    const id = `prod_makinari_${sku}`, lookup = `makinari_direct_${sku}_v1`, cents = centsFor(sku, env);
    let product;
    try { product = await stripe.products.retrieve(id); } catch (err) {
      if (err.code !== 'resource_missing' || err.statusCode !== 404) throw err;
    }
    check(!product || validProduct(product, sku, live), `Incompatible Product for ${sku}.`);
    if (withLinks && cents !== null && product && Object.hasOwn(lifetimeCredits, sku)) {
      check(product.description === description, `Review the outdated lifetime Product description for ${sku} before provisioning links.`);
    }
    const found = await stripe.prices.list({ lookup_keys: [lookup], limit: 2 });
    check(!found.has_more && found.data.length <= 1, `Ambiguous Price for ${sku}.`);
    const price = found.data[0];
    check(!price || (product && (cents === null || validPrice(price, sku, live, cents, lookup))), `Incompatible Price for ${sku}.`);
    entries.push({ sku, id, lookup, cents, product, price, params: { id, name, description, metadata: metadataFor(sku) } });
  }
  if (withLinks) {
    for await (const link of stripe.paymentLinks.list({ active: true, limit: 100 })) {
      const entry = entries.find(e => e.sku === link.metadata?.sku && link.metadata?.type === 'direct_license');
      if (!entry || entry.cents === null) continue;
      check(!entry.link, `Multiple active Payment Links for ${entry.sku}.`);
      await validateLink(stripe, link, entry, url, live);
      entry.link = link;
    }
  }
  for (const e of entries) {
    if (!e.product && options.apply) e.product = await stripe.products.create(e.params, key('product', e.params));
    if (e.product) check(validProduct(e.product, e.sku, live), 'Stripe Product verification failed.');
    log(`${e.sku}: ${e.product ? 'verified' : 'would create'} Product ${e.id}`);
    if (e.cents === null) { log(`${e.sku}: no approved amount supplied; skipping price and link.`); continue; }
    if (!e.price && options.apply) {
      const params = { product: e.id, currency: 'usd', unit_amount: e.cents, billing_scheme: 'per_unit', lookup_key: e.lookup,
        metadata: metadataFor(e.sku), ...(e.sku === 'credits_monthly' ? { recurring: { interval: 'month' } } : {}) };
      e.price = await stripe.prices.create(params, key('price', params));
    }
    if (e.price) check(validPrice(e.price, e.sku, live, e.cents, e.lookup), 'Stripe Price verification failed.');
    log(`STRIPE_${e.sku.toUpperCase()}_PRICE_ID=${e.price?.id ?? '(would create)'}`);
    if (withLinks && !e.link && options.apply) {
      const params = linkParams(e.sku, e.price.id, url);
      e.link = await stripe.paymentLinks.create(params, key('link', params));
      await validateLink(stripe, e.link, e, url, live);
    }
    if (withLinks) log(`${e.sku} Payment Link: ${e.link?.url || '(would create)'}`);
  }
}

async function main() {
  try {
    const args = process.argv.slice(2), links = args.includes('--links');
    if (args.includes('--help')) { console.log('Provision three Stripe direct license Products. --mode test|live --account acct_ID [--dry-run | --apply] [--confirm-live] [--links]. Without --links no checkout URL is created.'); return; }
    const options = parseOptions(args.filter(a => a !== '--links'));
    const stripe = new (require('stripe'))(validateKey(process.env, options.mode), { apiVersion: '2025-05-28.basil', timeout: 15000, maxNetworkRetries: 1 });
    await provision(stripe, process.env, options, links);
  } catch (err) { console.error(err instanceof CatalogError ? err.message : safeError(err)); process.exitCode = 1; }
}
module.exports = { provision, receiptUrl, centsFor, linkParams };
if (require.main === module) void main();