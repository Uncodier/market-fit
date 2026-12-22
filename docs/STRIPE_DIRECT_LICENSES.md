# Direct license purchases

These are three separate platform Products, not a store order, a credit top-up,
an AppSumo code, a per-seat charge, or an add-on to a site's Stripe subscription.
Do not change existing Engine/Foundry subscribers or partner licenses to launch them.

| Product | Payment | Included plan credits | Seats | Social | Included agent channels |
| --- | --- | ---: | ---: | ---: | --- |
| `prod_makinari_engine_lifetime` | One-time, operator-set price | 20/month for first 12 months from first activation | 5 | 3 | Web + 1 custom |
| `prod_makinari_foundry_lifetime` | One-time, operator-set price | 100/month for first 12 months from first activation | 10 | 6 | Web + 3 custom |
| `prod_makinari_credits_monthly` | USD 10/month per site | 50/paid month | 5 | 3 | Web only |

## Instructions to share with a buyer

The [Lifetime License Agreement](https://www.makinari.com/terms/lifetime-licenses)
distinguishes access for the commercial life of the product from the initial
12 consecutive months of promotional credits. Uncodie Corp may extend the
promotion; neither moving a license nor buying extra credits restarts it.
This is a contractual term for new direct lifetime sales, not a scheduled
cutoff, a change to AppSumo purchases, or a limit on Credits Monthly renewals.

1. Use the Stripe purchase link from the landing page, Product Hunt, or your campaign. Enter an email you can verify. No site or Makinari login is needed at checkout.
2. After payment, the confirmation page tells you whether the license has been recorded. If payment is still being verified, do not buy again.
3. Already have an account? Sign in with your checkout email and open **Licenses** (`/licenses`). New to Makinari? Check that inbox for the invitation, set up your account and open **Licenses**. The checkout receipt is not an activation code or proof that you control the email.
4. Select an eligible site you manage, or create a site first, then activate. The first successful activation links that purchase to your account. If you later change your verified sign-in email, use the same account to manage the license. A purchase does not replace existing paid coverage or create a separate allocation for each site.
5. To move a **direct lifetime license**, deactivate it on the old site, then activate it on the new one. Only one site at a time. Moving it must not refill spent credits. A monthly license binds to one site and is managed as a recurring subscription. Plan credits do not roll over. Purchased credit packs remain separate.
6. To cancel **Credits Monthly**, open **Licenses**, choose **Stop renewal** on that purchase and confirm. You can do this before activation or after losing access to the site. Renewal stops at the end of the current billing period. This does not shorten paid access, refund a charge, settle an unpaid invoice, or affect another subscription. If confirmation fails, retrying the same action is safe.

An active no-card Startup trial is replaced only on confirmed activation; unused
trial credits expire. Existing subscriptions and other paid licenses are not
overwritten. Sites with unresolved billing or an open subscription checkout
require review. Standard credit packs can still be bought separately. Direct
licenses do not currently offer self-service connection add-ons: the existing
site subscription checkout would charge another base plan and is blocked.

## Limited Lifetime launch (replaces Lifetime Payment Links)

Founder maps to Engine; Business maps to Foundry. Credits Monthly is independent.
The five USD price pairs are $69/$179, $79/$199, $99/$249, $129/$299 and $149/$349.
Both products share the first 50, 150, 500, 1,000 and 2,000 cumulative sales.
Never publish fixed launch Payment Links. Use `/buy/founder` and `/buy/business`
on the configured app origin. `GET /api/licenses/launch` provides anonymous totals
and current USD prices in cents, not reservation IDs or payment information.

1. Run `node scripts/stripe-lifetime-launch.cjs --mode test --account "$STRIPE_EXPECTED_ACCOUNT_ID" --dry-run` in the approved account environment. Use `--apply` only after reviewing the preview. Repeat the preview to verify two products and ten prices. Live changes require `--mode live --apply --confirm-live` and separate approval.
2. Configure the returned `ids` object as `STRIPE_LIFETIME_LAUNCH_PRICES` (JSON, server only) and `DIRECT_LICENSE_APP_ORIGIN` as `https://app.makinari.com` in production. Never mix modes. Local Checkout requires a disposable localhost DB pinned by `DIRECT_LICENSE_TEST_DATABASE_ORIGIN` and `http://localhost:3000` as the app origin.
3. Install `20261221030000_lifetime_launch.sql` after the direct-license stack, then deploy the purchase pages and webhook together. Subscribe the platform endpoint to `checkout.session.expired` in addition to completed, refund and dispute events. Verify the live agreement, Stripe terms setting, Redis admission, invitations, and payment-to-redemption in a sandbox before advertising.
4. Public GETs do not reserve. The same-origin POST requires the displayed stage and `x-accepted-lifetime-terms` matching the current agreement before using the server catalog. The header is a pre-check, not proof of consent. Stripe still collects consent. Unpublished slots expire in three minutes; bound sessions last 31 minutes and are released only after Stripe confirms expiration. If all remaining spots are held, retrying checkout checks overdue sessions. Never free a slot based only on elapsed time. Investigate paid sessions with pending delivery by replaying the verified webhook, not by deleting reservations.
5. Once launch configuration is present the legacy Lifetime Payment Link flow is denied. Check for outstanding historical links and purchases first. Never enable both flows concurrently. Credits Monthly still uses the separate monthly Price and link below.

## Legacy Stripe catalog and monthly links

Use `npm run stripe:direct-licenses -- --help`. This is an operator script, not
a request handler. Provide the matching server key and expected Stripe account
from an approved environment. It never reads dotenv automatically.

```sh
npm run stripe:direct-licenses -- --mode test --account "$STRIPE_EXPECTED_ACCOUNT_ID" --dry-run
npm run stripe:direct-licenses -- --mode test --account "$STRIPE_EXPECTED_ACCOUNT_ID" --apply
```

Omit `STRIPE_ENGINE_LIFETIME_USD_CENTS` and `STRIPE_FOUNDRY_LIFETIME_USD_CENTS`
until the one-time USD prices are approved. The operator can create the two
Products without Prices or purchase links. The monthly Price is always USD 10.
`--links` is a separate opt-in. Set `DIRECT_LICENSE_APP_ORIGIN` to the **app**
origin (not the marketing site). For local sandbox tests only, use
`http://localhost:3000`. For live creation use `--mode live --apply --confirm-live`
and verify the expected live account before any write. Catalog creation is not
atomic across Stripe requests; rerun the preview after a partial failure.

In sandbox mode the webhook also requires `DIRECT_LICENSE_TEST_DATABASE_ORIGIN`
to match the **disposable** `NEXT_PUBLIC_SUPABASE_URL`. Production deployments
and the known shared Makinari database do not accept test license grants, even
if a local dev server uses sandbox Stripe keys. Do not send a test invitation
to a real customer or forward the sandbox webhook to the shared database.

Install the returned dedicated `STRIPE_ENGINE_LIFETIME_PRICE_ID`,
`STRIPE_FOUNDRY_LIFETIME_PRICE_ID` and/or `STRIPE_CREDITS_MONTHLY_PRICE_ID` in
the platform webhook environment. Do not reuse the $10 connected-account add-on.
Each link sells exactly one SKU, card, USD, no discount, tax or shipping, with
`type=direct_license` and `sku` on the link and the underlying PaymentIntent
or Subscription. Do not edit these links into a different product or add other
line items. Return to `/licenses/success?session_id={CHECKOUT_SESSION_ID}`.
Never place a secret key, buyer email, license ID or account token on the landing page.

After verifying fulfillment, set the commercial site's public build variables
`NEXT_PUBLIC_STRIPE_ENGINE_LIFETIME_LINK`, `NEXT_PUBLIC_STRIPE_FOUNDRY_LIFETIME_LINK`
and/or `NEXT_PUBLIC_STRIPE_CREDITS_MONTHLY_LINK` to the corresponding **live**
`https://buy.stripe.com/…` links. Missing/test links do not render a sale CTA.
Use the same Stripe-hosted link on Product Hunt; no referrer is required.

### Lifetime-only checkout gate

Keep the English snapshot in `app/buy/[plan]/lifetime-agreement.tsx` identical to the published agreement. New launches use version 1.1; the webhook also honors already-bound 1.0 sessions with Stripe consent. Before rollout, check the catalog dry run for older Price metadata and reconcile any mismatches with the operator. Never relabel past purchases.

1. Publish the approved commercial agreement and verify that a signed-out buyer can open the exact URL and version in [`config/lifetime-license-terms.json`](../config/lifetime-license-terms.json). Preserve the text of each published revision. The checkout disclosure does not implement credit expiry: verify the matching entitlement behavior before offering the promotion.
2. Verify the account's **Public details → Terms of service URL** contains a valid general terms URL. Stripe requires this for its checkout checkbox. Do **not** substitute the lifetime agreement in the account-wide setting: the lifetime links supply their own linked checkbox text. Credits Monthly keeps its existing checkout.
3. In an approved sandbox, preview with `--dry-run --links` and the approved amounts. For selected lifetime SKUs the script rejects stale Product descriptions, mismatched checkbox/submit copy or consent settings, and outdated `lifetime_terms_version` on known active links or their PaymentIntent data. It never updates or deactivates them. Before replacing a link, inventory existing lifetime offers, preserve prior purchase evidence, and obtain approval to retire stale links and correct their Product descriptions. Replace campaign URLs as well as landing-page links; removing a CTA does not disable a Stripe URL.
4. On each new lifetime checkout, open the linked agreement, verify the amount and promotion summary, and confirm that payment is blocked until the checkbox is checked. After an authorized sandbox purchase, verify its Checkout Session has `consent.terms_of_service=accepted` and the matching `metadata.lifetime_terms_version`. The revision identifies the offer; by itself it is not evidence of acceptance. Never backfill consent or apply a new revision to earlier purchases.

Offline regression check (no Stripe calls): `npm test -- --config jest.stripe-offline.config.cjs --runInBand --runTestsByPath __tests__/scripts/stripe-direct-licenses.test.js`.

## Purchaser ownership rollout

Install `20261220010600_direct_license_purchaser_ownership.sql` with the direct-license stack before opening sales. Settlement, invitations and list reads leave new purchases pending by checkout email. Only a successful redemption by the matching verified Auth account pins the purchase. A site move, payment replay or account email change does not change the pin or the original checkout evidence. Deleting an Auth account does not make a redeemed purchase pending again.

If the target has already processed redemptions, stop for an evidence-based reconciliation first. The earlier schema did not record the redeeming account. The migration rejects existing assignment or saved usage without an owner rather than guessing from the current email or site manager. Do not release the account routes without checking both companion contracts:

- **Stop renewal:** `POST /api/licenses/subscription` accepts same-origin JSON with only `licenseId`. It checks the verified purchaser against `list_my_direct_licenses()` before reading the license's private Stripe references and again before changing renewal. It verifies the original Checkout, customer, subscription and exact configured monthly Price, then sets only `cancel_at_period_end`. It does not open a customer-wide portal, pin an unredeemed purchase, update an email, or modify local entitlements. The signed webhook remains responsible for payment and expiration. An already scheduled request is a no-op; custom cancellation dates and managed schedules require billing support.
- **Checkout invitation:** the delivery claim must check the specific purchase under lock and skip delivery for a non-NULL `purchaser_user_id`, including on payment replay. Delivery and completion never confer ownership. Only the redemption transaction sets the pin.

## Paid invitation delivery and recovery

Install `20261220010800_direct_license_invitation_outbox.sql` **before** enabling sales. New settlements create exactly one outbox row in the same transaction. There is no historical mail backfill. The signed webhook attempts delivery **after** commit, so even an email outage does not delay a verified purchaser's entitlement. A purchase, receipt or email link never activates a site.

Set `DIRECT_LICENSE_APP_ORIGIN` in the **webhook/worker** environment as well as in the operator environment. Use the canonical HTTPS workspace origin with no trailing slash (local development/test: `http://localhost:3000`). Allowlist its exact `/licenses` URL in Supabase Auth. The supported invite template is the project's **Send Email Hook**, or an equivalent trusted token-hash template that builds `/auth/confirm` with `type=invite`, `token_hash`, and the URL-encoded `redirect_to`. Test the resulting link on another device: a click must establish a session and continue through password setup to `/licenses`. An implicit-flow fragment, a sender-side PKCE verifier, and a legacy team callback are not substitutes. Disable click tracking and redact Auth URLs/query strings at ingress and in mail diagnostics.

For an existing Auth account, no invitation or second account is created. Sign in normally and verify the checkout address; an unverified signup must complete its own verification first. Auth acceptance of a new-user invitation is not proof of inbox delivery. If the invitation expires or mail never arrives, use ordinary account setup/recovery with the same address. Do not purchase again.

- Signed event retries are the primary delivery attempt. For backlog repair, configure an approved server worker to `POST /api/licenses/invitations/recover` periodically, with the existing server-only `x-api-key` (`SERVICE_API_KEY`), no query and **no body**. Each invocation handles at most five database-selected attempts. This change does not enable a hosted schedule. The response is empty (`204` or retryable `503`); never expose a public resend or account lookup.
- Monitor counts/age by `direct_license_invites.state` privately. `pending` is retryable; definitive pre-send rejections back off. `sending` is owned by one attempt. `accepted` means Auth acknowledged; `existing_account` means no new Auth invite is needed, not that the user has verified or read email. `not_needed` includes known revocation or prior redemption. The claim also suppresses suspended/expired periods. State never controls license access.
- Supabase Auth has no invite-send idempotency key. Lost responses, mail-hook timeouts, or abandoned sends without independent Auth evidence go to `review`; never blindly resend. Check Auth and provider status through approved private tools, without exporting mailboxes or links. If a buyer can authenticate, they can claim the license without resolving the email journal. For a **proven non-send** only, a database owner can reconcile that exact attempt with `finish_direct_license_invite(..., 'retry')` under an approved procedure. Do not reset batches or treat missing provider logs as proof of failure.

## Acceptance before enabling sales

The coordinated direct-license migrations are mirrored byte-for-byte in the
canonical `makinari-db-scheme` checkout. Install each version only once using
the approved schema-owner workflow, **before** deploying consumers. The local
release set, in order, is `20261220005800`, `05810`, `05820`, `05900`, `10000`,
`10100`, `10200`, `10300`, `10310`, `10600`, `10800`, `11500` and `12000`
(same `20261220` date prefix; leading zeroes omitted in the abbreviated suffixes).
Do not apply unrelated pending SQL or duplicate these versions from both repos.
The last migration adds the explicit legacy-channel capability for the matching
API/worker; absence of this capability is not permission to dispatch. Local SQL
and test coverage are not evidence of a remote migration or live fulfillment.

Before publishing live offers, validate existing customer channel integrations
as well as the Credits plan. The [API compatibility checklist](../../API/docs/LEGACY_AGENT_CHANNELS.md)
covers the retired site-less Meta send routes and older AgentMail inboxes that
need verified site ownership. Do not bypass these checks or advertise working
legacy routing based solely on an existing settings row. Drain old worker
pollers after deploying the [matching outreach preflight](../../Workflows/docs/OUTREACH_CONFIGURATION.md).

- Apply the reviewed, forward-only migrations to an explicitly approved sandbox,
  deploy matching web/API/worker code, configure Auth invitation delivery and
  trusted return origins, and install the matching Stripe webhook endpoint and secret.
- Buy each SKU using an existing and a new buyer. Verify the right inbox/site can
  redeem, someone else's cannot, and delayed Stripe confirmation does not claim success.
- Repeat paid events in different orders. Verify only one license and one credit
  window. Spend, deactivate and move a lifetime license; check both sites, balances,
  seats and channels. Check cancellation, payment failure, refunds and disputes.
- For the monthly tier, verify 50 included credits (not a purchased top-up), zero
  included custom channels, and protected purchased balances on renewal and expiry.
- Do not publish test links as live offers or turn catalog creation into a rollout.