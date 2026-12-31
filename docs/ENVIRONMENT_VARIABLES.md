# Environment Variables

## Personal attendance sign-in

`NEXT_PUBLIC_ATTENDANCE_SMS_ENABLED=true` and `NEXT_PUBLIC_ATTENDANCE_WHATSAPP_ENABLED=true` expose the corresponding phone OTP options in the personal clock. Both default off. These are public UI switches, not permissions or provider configuration. Enable an option only after testing the project's Supabase Auth delivery provider with a real test number. For email OTP, the Auth email template must deliver the one-time code. Do not place phone codes, QR references, biometric data or punch coordinates in analytics. Telegram and biometric live punching are not enabled by these switches.

`ATTENDANCE_INSTANCE_TOOLS_ENABLED` and `ATTENDANCE_GEAR_TOOLS_ENABLED` independently enable server-side tool discovery for reviewed adapters. They default off and do not provision or register an external runtime. See [Attendance assistant API](ATTENDANCE_ASSISTANT_API.md).

## Payroll cutoff worker

For the separate payroll cutoff worker, `ATTENDANCE_PAYROLL_WORKER_SECRET` is a server-only random secret of at least 32 characters. An approved external scheduler can POST an empty request to `/api/attendance/payroll/cutoff` using `Authorization: Bearer <secret>`. It processes at most ten eligible preauthorized sites per call and only creates drafts. No schedule is installed by the application.

## Procurement replenishment worker

`PROCUREMENT_REPLENISHMENT_WORKER_SECRET` is a server-only, securely generated
secret of at least 32 characters. An approved external scheduler supplies it as
a Bearer token on empty-body POSTs to `/api/procurement/replenishment/process`.
It is never browser-visible. Without it, the worker fails closed. See
[Inventory replenishment](PROCUREMENT_REPLENISHMENT.md) for migrations, queue
semantics, authority checks and deployment prerequisites. No scheduler is
installed automatically.

## API-owned worker scheduling

Internal POST dispatch of marketplace recovery and credit auto-top-up workers
uses the existing `SERVICE_API_KEY` in `x-api-key`. These workers no longer use
`CRON_SECRET` in market-fit. Their schedules and `CRON_SECRET` live in API; API
uses its existing `NEXT_PUBLIC_APP_URL` to reach this application. No additional
worker-specific variables are needed. Provider webhooks and encryption
configuration are unchanged. Never expose the service key through
`NEXT_PUBLIC_*` or commit its value.

The [direct license invitation worker](STRIPE_DIRECT_LICENSES.md#paid-invitation-delivery-and-recovery)
uses the same internal POST credential, with no schedule enabled by default.
Set `DIRECT_LICENSE_APP_ORIGIN` in both the application and the catalog operator
environment. Allowlist its exact HTTPS `/licenses` redirect for Auth invitation mail.

Create `.env.local` from `.env.example` for local development:

```bash
cp .env.example .env.local
```

`.env.example` is a partial, secret-free starter template; it is not a complete
runtime manifest. This document maps additional feature-specific configuration
used by the code. Never copy production secrets into committed files.

## Visibility rules

### Marketplace integrator applications

The default **Connect with Makinari** flow reads server-only application
credentials. Production requires `UBER_EATS_CLIENT_ID`, `UBER_EATS_CLIENT_SECRET`,
`RAPPI_CLIENT_ID`, `RAPPI_CLIENT_SECRET`, and `RAPPI_INTEGRATION_ID` (Rappi TAM setup).
Sandbox is independently configured using `UBER_EATS_SANDBOX_CLIENT_ID`,
`UBER_EATS_SANDBOX_CLIENT_SECRET`, `RAPPI_SANDBOX_CLIENT_ID`,
`RAPPI_SANDBOX_CLIENT_SECRET`, and `RAPPI_SANDBOX_INTEGRATION_ID`. There is no
production-credential fallback for sandbox. The approved provider app must register
the exact callback under `NEXT_PUBLIC_APP_URL` shown in
[Marketplace orders](MARKETPLACE_ORDERS.md#merchant-connection-model).

For Makinari's Uber app, configure `UBER_EATS_WEBHOOK_SIGNING_KEY` with the exact
**Signing Key** configured under **Primary Webhook → Basic HMAC**. Sandbox uses
`UBER_EATS_SANDBOX_WEBHOOK_SIGNING_KEY`. These server-only values are independent
of `UBER_EATS_CLIENT_SECRET` / `UBER_EATS_SANDBOX_CLIENT_SECRET`, which remain OAuth
credentials. Both order and store-provisioning webhooks use the signing key. There
is no OAuth-secret or production fallback when the platform signing key is empty;
the app is not marked ready until it is configured. If Uber's signing key is the
same as the app secret, explicitly set the same value in both variables.
Third-party apps retain their own client-secret signing contract; Makinari's
global signing key is never applied to their webhooks.

Keep these values in the root `market-fit/.env.local` for local development and
private environment settings for the deployed market-fit server. The separate API
cron project and browser do not need these secrets. Restart the local server after
changes. Never put them in `next.config`'s `env` option (which bundles values).

`ENCRYPTION_KEY` and `NEXT_PUBLIC_APP_URL` are reused. Do not place application
secrets in `NEXT_PUBLIC_*` or copy them into tenant secrets. Optional third-party
application credentials are entered through the Advanced UI and encrypted on the
server; they do not override Makinari's app. These variables are application
onboarding configuration, not new worker/scheduler variables.

- Variables prefixed with `NEXT_PUBLIC_` may be bundled into browser code.
- Supabase service keys, Stripe secrets, OAuth client secrets, API keys,
  encryption keys, cron secrets, and test credentials are server-only.
- A server-only secret must never gain a `NEXT_PUBLIC_` prefix.
- Production code should fail closed when a required secret is absent; do not
  add fallback credentials.

## Core application

```dotenv
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN=
SUPABASE_SERVICE_ROLE_KEY=
```

`NEXT_PUBLIC_APP_URL` is used for redirects, public links, OAuth callbacks, and
trusted checkout origins. The anon key is intentionally browser-visible and
depends on RLS. The service-role key bypasses RLS and must remain server-only.

**First-party production endpoint:** use `https://db.makinari.com` for `NEXT_PUBLIC_SUPABASE_URL`,
not a Studio URL, local admin tunnel, or individual project's provider hostname. This DNS name
can remain unchanged when the underlying gateway moves. Configure public variables **at build
time** and rebuild/redeploy web bundles when they change; already open tabs keep the old values.
New Vercel production bundles refuse any other first-party URL. Preview/QA must keep their own
explicit isolated endpoints and keys; do not point a preview at production to pass this check.
The connector/customer projects and `NEXT_PUBLIC_REPOSITORIES_SUPABASE_URL` are separate trust
boundaries, not alternate endpoints for the Makinari database.

For a transition, set `NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN` to the single former project's
exact HTTPS origin alongside the stable gateway. It allows display of historical media and rewrites
recognized **public** Storage object/render URLs in catalog, avatar, generated video and outgoing
social attachment paths. It is not used for Auth, REST, RPCs, Realtime, SQL or redirect failover.
Public delivery options emitted by the SDK (including `cacheNonce`) are preserved. A still-valid
signed video on the legacy origin opens there for saving without a cross-origin `fetch`.
Expired signed/private links must be reissued after authorization, not rewritten; external project URLs are not mapped onto
Makinari. Inventory and reconcile other persisted/raw links and already-sent URLs before retiring
the old origin. The browser's first-party CSP and Next image rules no longer allow every hosted
Supabase project; configure the legacy origin before releasing the tightened policies if needed.
Check the public Supabase URL baked into the currently served sign-in bundle before rollout;
an environment file or DNS alias does not tell you which URL that client uses. The SDK derives
its default cookie name from the first hostname label. A client switching from a project URL to
the gateway will not read the former project's session; plan a new sign-in for those users.
The legacy Storage option does not import sessions. Keep the stable domain and its existing
auth cookie namespace across the cutover. Preserving
cookie names or expiring stale PKCE cookies is not proof that sessions survive a key change:
verify an existing session refresh, recovery/OAuth redirects, private objects, signed URLs, a
permitted/denied RLS pair and a Realtime event on the destination before switching traffic.

## Sales contracts

See [Contracts rollout](CONTRACTS_DESIGN.md#deployment-checklist). Do not enable live signing on a partial schema or log signing payloads.

- **Web server:** `CONTRACT_SIGNING_KEY` is a private base64url string from at least 32 random bytes (43–128 characters). Provision only the binary SHA-256 digest of its exact UTF-8 string in `sales_contract_private.gateway.digest` through the approved secret provisioning process. The table has a single row and defaults to empty (closed). Never ship this value to the browser or paste it into SQL, logs or migration files. Rotation requires coordinating the web secret and database digest.
- **Web server:** `API_SERVER_URL` and `TRANSACTIONAL_EMAIL_SERVICE_KEY` (existing `SERVICE_API_KEY` fallback) for internal mail. Set `SALES_CONTRACTS_AI_ENABLED=true` only with approved OpenRouter processing through the authenticated text API. AI is not required to prepare or sign an agreement.
- **API server:** `CONTRACTS_APP_ORIGIN` is the exact public HTTPS origin of this web deployment, without trailing slash. Signing mail requires `TRANSACTIONAL_EMAIL_PROVIDER=zavu` and a configured transactional sender. Disable link tracking. `SALES_CONTRACTS_ASSISTANT_ENABLED=true` separately enables the four interactive, read-only tools. Never use a service key as a user session.
- **Scheduler:** configure an independent `CRON_SECRET` (at least 32 characters). The [scheduled handler](../app/api/contracts/dispatch/route.ts) accepts only a bearer-authenticated GET without query parameters, cookies or body. The proposed Vercel schedule runs every 15 minutes. Verify plan support before deployment. Jobs claim at most 12 emails and one pending certificate per run; user actions also request immediate delivery. Monitor unconfirmed deliveries and pending certificates. A new link invalidates the previous invitation.

## External orchestration API

```dotenv
NEXT_PUBLIC_API_SERVER_URL=http://localhost:3001
API_SERVER_URL=http://localhost:3001
SERVICE_API_KEY=
```

The API server owns robot/workflow orchestration and selected external
integrations. `SERVICE_API_KEY` authenticates server-to-server calls. Do not
expose provider credentials through the public API URL.

`WORKFLOW_CONNECTOR_READS_ENABLED` belongs only on the orchestration API and
scheduled worker. Only the exact value `true` enables delegated catalog reads from published tasks. It does not grant permission, provision an account, or change Ask or
Support. See the [migration order and release gates](WORKFLOW_CONNECTOR_CRON.md).

Shared procurement and Inventory Minimums icons also require `SERVICE_API_KEY`
and Redis admission on cache misses. `/api/images/modules/{itemKey}` generates
only fixed server-owned prompts against Makinari's `SUPPORT_SITE_ID`; selected
workspace sites are not billed. Cached Makinari image reads need no service key.

Support chat identity uses this trusted API URL and the signed-in user's
server-validated Supabase session, not `SERVICE_API_KEY`. Its signing secret
belongs only in the API deployment. See [Support chat identity](CHAT_IDENTITY.md)
for rollout requirements and exact-origin validation.

The public storefront visitor-session bridge uses the existing server-only
`SERVICE_API_KEY` after public-site validation and requires Redis admission.
Visitor requests after bootstrap carry only the API-issued visitor proof.
Generated-image cache delivery uses `NEXT_PUBLIC_SUPABASE_URL`. Public storefront
cache misses may generate using the server-only `SERVICE_API_KEY` after resource
authorization and fail-closed Redis admission, charged to the resolved site.
Workspace generation uses the verified user bearer, never a browser API key. See
[Public visitor sessions and image delivery](PUBLIC_VISITOR_AND_IMAGE_DELIVERY.md).

## Stripe

```dotenv
STRIPE_SECRET_KEY=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_STARTER_PRICE_ID=
STRIPE_STARTUP_PRICE_ID=
STRIPE_ENTERPRISE_PRICE_ID=
STRIPE_ACCOUNT_ADDON_PRICE_ID=
STRIPE_STARTER_ANNUAL_PRICE_ID=
STRIPE_STARTUP_ANNUAL_PRICE_ID=
STRIPE_ENTERPRISE_ANNUAL_PRICE_ID=
STRIPE_ACCOUNT_ADDON_ANNUAL_PRICE_ID=
STRIPE_ENTERPRISE_LEGACY_MONTHLY_PRICE_IDS=
STRIPE_ENTERPRISE_LEGACY_MONTHLY_AMOUNT=
CHECKOUT_RETURN_ORIGINS=
```

`CHECKOUT_RETURN_ORIGINS` is a comma-separated list of additional exact origins.
Wildcard subdomains are not accepted. Keep test and live Stripe keys, price IDs,
and webhook secrets in matching environments.

Subscription prices are server-only configuration and validated against Stripe:
USD licensed recurring prices, interval count one, monthly $23/$99/$500 and
annual $248.40/$1069.20/$5400 for Engine/Foundry/Enterprise. Connected-account
addons cost $10/month or $108/year each (10% annual discount). All subscription
checkout selections need configured real prices; missing annual configuration
returns `503`, never a monthly or dummy-price fallback. See
[Stripe setup](STRIPE_SETUP.md) for hosted update confirmation prerequisites.

Historical Enterprise invoice/lifecycle verification has a separate read-only
allowlist: `STRIPE_ENTERPRISE_LEGACY_MONTHLY_PRICE_IDS` is a comma-separated list
of explicitly operator-verified retired Enterprise Price IDs, and
`STRIPE_ENTERPRISE_LEGACY_MONTHLY_AMOUNT` must be exactly `49900` (USD cents,
$499/month). Set both or neither; missing/malformed values, duplicate IDs,
collisions with another plan or annual/addon price, and unknown historical IDs
fail closed. Verify every allowlisted Price's intended Enterprise product,
Stripe account/mode, USD amount, and licensed monthly interval before rollout.
This is not automatic discovery based on a $499 amount or metadata. The handler
also verifies the provider Price and full gross invoice lines before settlement.

Inventory **all** preexisting $499 Enterprise monthly IDs used by active,
past-due, and historical subscriptions/invoices, not only the currently configured
checkout ID. Keep those IDs in this server-only allowlist and configure
`STRIPE_ENTERPRISE_PRICE_ID` separately with the validated active $500/month
Price for new purchases. If the old ID still occupies that variable during
rollout, the allowlist admits it only for read proof; checkout continues to
reject its $499 amount. Historical configuration is never used to create or
update checkout prices. Do not commit actual IDs/credentials or change live
configuration without approval. See [invoice recovery](STRIPE_INVOICE_RECOVERY.md)
for rollout and paid-invoice recovery order.

See [Stripe setup](STRIPE_SETUP.md) and
[Stripe webhook security](STRIPE_WEBHOOK_SECURITY.md).

## Public-token and asset-proxy operations

```dotenv
PUBLIC_DOCUMENT_TOKEN_TTL_DAYS=30
ASSET_PROXY_MAX_BYTES=
ASSET_PROXY_TIMEOUT_MS=
```

- Public document token lifetime is clamped to 1–365 days.
- Asset proxy limits have code defaults; set them only when the deployment
  requires different positive integer values.

## Stored integration secrets

```dotenv
ENCRYPTION_KEY=
LEGACY_ENCRYPTION_KEY=
```

These keys protect retrievable integration credentials. Current legacy code
contains a literal fallback value; production environments must set an
independent strong key and treat a missing value as security debt. Rotating
these values requires a credential migration because existing ciphertext may
depend on the previous key.

## Authenticated E2E tests

```dotenv
TEST_BASE_URL=http://localhost:3000
TEST_ADMIN_EMAIL=
TEST_ADMIN_PASSWORD=
TEST_SITE_NAME=
TEST_CATALOG_CATEGORY_NAME=
TEST_RECORD_CATEGORY_NAME=
TEST_CAMPAIGN_NAME=
```

The test account must be non-production and contain only disposable data.
`auth.setup.ts` writes browser state below `.auth/`; do not commit it.

## Optional integrations

Only configure the variables for enabled features:

```dotenv
# Cloudflare and Vercel
CLOUDFLARE_CLIENT_ID=
CLOUDFLARE_CLIENT_SECRET=
VERCEL_API_TOKEN=
VERCEL_PROJECT_ID=
VERCEL_TEAM_ID=
MARKET_FIT_ORIGIN=

# Secondary repositories Supabase project
NEXT_PUBLIC_REPOSITORIES_SUPABASE_URL=
REPOSITORIES_SUPABASE_SECRET_KEY=

# Twilio
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
# Exact public callback URL configured in Twilio. Recommended when a reverse
# proxy changes the request host or protocol.
TWILIO_WHATSAPP_WEBHOOK_URL=

# Document and booking email (server only)
API_SERVER_URL=
SERVICE_API_KEY=
# General server-only support mailbox
SUPPORT_EMAIL=
# Optional recipient override for authenticated POS sync error reports
POS_SYNC_ERROR_EMAIL=

# AI providers
SHIPLIGHT_API_TOKEN=
GOOGLE_API_KEY=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
VERCEL_AI_GATEWAY_API_KEY=
WEB_AGENT_MODEL=

# AppSumo
APPSUMO_CLIENT_ID=
APPSUMO_CLIENT_SECRET=
APPSUMO_API_KEY=
APPSUMO_REDIRECT_URI=

# Upstash Redis request admission and short-lived caches. REDIS_URL includes
# credentials, for example rediss://default:TOKEN@INSTANCE.upstash.io:6379.
REDIS_URL=
# Site selector metadata uses this same Redis transport opportunistically (60s TTL).
# Redis outages fall back to the database; auth and location verification never do.
# Cache keys include the Supabase URL and VERCEL_ENV/NODE_ENV plus the actor hash.
# Keep false during rollout. Set true in production after Redis availability
# monitoring is in place to fail closed on protected high-cost routes.
REDIS_REQUIRED=false
ANALYTICS_MAX_RANGE_DAYS=93
ASSET_PROXY_MAX_BYTES=26214400

# Reddit
REDDIT_CLIENT_ID=
REDDIT_CLIENT_SECRET=
REDDIT_USER_AGENT=
```

Trends uses Google and Reddit only. Twitter/X Trends and its API route have been
removed; no X Trends token or paid API access is needed. Twitter/X social
publishing accounts and their OAuth configuration are independent and unchanged.

Some legacy or narrow integrations reference additional variables. Before
deploying one, search that integration's source for `process.env` and add only
the required values to the deployment secret store.

### Document and booking email

Apply the API repository's `20261222210000_web_email_delivery.sql` migration
through the approved deployment process, then deploy the API before the web.
Use the same trusted API origin as POS. Set a matching, dedicated server-only
`TRANSACTIONAL_EMAIL_SERVICE_KEY` on both services, or omit it on both to use
the existing `SERVICE_API_KEY`. Never fall back to another key on a rejection.
The API requires `TRANSACTIONAL_EMAIL_PROVIDER=zavu`, the verified pinned sender,
licensed site, connection, encryption key and cron secret. See the API repository's
`docs/TRANSACTIONAL_EMAIL.md` for rollout order, retention and recovery limits.
Check the authenticated GET from a trusted web environment with the deployment
variables already loaded (no email, credentials or response bodies printed):

```bash
npx --no-install ts-node --transpile-only --compiler-options '{"module":"commonjs","moduleResolution":"node"}' scripts/check-transactional-email.ts
```

401/403 means check the two deployed credentials and target; 503 means the
endpoint is not ready. Use the `Transactional email unavailable` log event for
operator alerts independent of Zavu. Redis groups these by cause for 15 minutes.
Limit PDFs to 3 MB, calendars to 64 KB and bookings to 20 guests. An acknowledged
operation is processing, not yet sent. Never replay an uncertain send automatically.

### POS sync error email reporting

For POS sync diagnostics, set `POS_SYNC_ERROR_EMAIL` to one mailbox, or set
`SUPPORT_EMAIL` if the POS override is empty. An invalid override is rejected.
The web server calls the orchestration API's `POST /api/agents/tools/system_notification`
with only the `email` channel. Configure the trusted `API_SERVER_URL` (or
`NEXT_PUBLIC_API_SERVER_URL`) and matching private `SERVICE_API_KEY`. The API
owns the transactional sender and provider; the POS does not use web SendGrid keys.
Clients cannot choose recipients. Reports require authenticated access to the
reported site. Automatic reports identify the stage, UTC report time, authenticated
operator fingerprint and, where available, HTTP status, queue ID and timestamps,
order reference, location, register session, intent and line count. Operator-requested
order reports can also include the [bounded order diagnostic](POS_CHECKOUT_RECOVERY.md#explicit-resolution-actions), never an outbox payload.
Error prose is replaced with a fixed diagnostic classification to avoid forwarding
secrets, names, contact details or embedded payloads; mutation IDs are SHA-256
fingerprints, not raw client text. The tool receives a plain-text diagnostic.

Reporting requires the existing `REDIS_URL` admission service and fails closed
when it is unavailable, regardless of `REDIS_REQUIRED`. Server limits are 10
admitted attempts per site and per authenticated user in 15 minutes per channel
(manual and automatic have separate budgets), plus one
per site/operation/mutation fingerprint in 15 minutes (without a mutation ID,
one per site/operation). Changing error text or attempt counts does not bypass
that suppression. Same-report suppression is checked first, so repeated identical
reports do not consume aggregate site/user admission. Limits count before the
notification API request, so a failed send
can consume the suppression window; retries may remain limited until it expires.
Confirmed automatic sends have a separate 30-day Redis receipt per mailbox, site,
operation, mutation, stage and error, shared across operators. The device keeps up
to 200 opaque incident fingerprints across reloads until recovery, replacement,
eviction or local POS data removal. Retry counts and queue timestamps do not
constitute a new incident. These receipts never clear an operator alert or change
payment state. A failed catalog revision check alone does not send a report when
the fallback snapshot succeeds.
This is best-effort flood prevention, not a durable exactly-once delivery queue.
The API limits general and automatic notifications to one attempt per site and mailbox per hour.
Deploy the API's service-authenticated manual POS channel before the web client. That channel
uses a separate atomic limit of ten manual sends per site per 15 minutes. An email-only manual
diagnostic requires the server-owned `x-pos-manual-report: 1` header and a verified service credential.
A skipped, rejected, or unconfirmed email is not a delivery receipt, even on HTTP 200. The web
request rejects redirects, with no provider fallback. Automatic sends wait up to
15 seconds; manual sends wait up to 30 seconds, outside the browser Server Action
queue. A verified manual acceptance can be reused for one hour by the same
authorized operator, for the same mailbox and diagnostic, without sending again.
Success requires `success: true` and `data.email_sent: true`; it does not confirm
inbox delivery or change the payment state.
Set these values only in private local/server environment configuration; this
change does not apply configuration or send test emails to a remote environment.

`NEXT_PUBLIC_API_KEY` and `NEXT_PUBLIC_API_SECRET` are not required for site
setup or connectivity diagnostics. Site setup now uses the user's session via
the authenticated same-origin proxy, and diagnostics use the public status
endpoint. Do not configure service credentials in browser-visible variables.
If a real service secret was previously published through either variable,
remove it from public deployment configuration and rotate it server-side.

## Debugging

```dotenv
NEXT_PUBLIC_DEBUG=
NEXT_PUBLIC_LOG_LEVEL=
```

These values are public. Never log tokens, authorization headers, personal data,
payment details, or complete provider payloads when debugging.

## Robots HTML image delivery

`NEXT_PUBLIC_ARCHIVE_CLOUDINARY_CLOUD_NAME` is an optional public **cloud name**, not a URL or secret. Set it at frontend build time to the API's `ARCHIVE_CLOUDINARY_CLOUD_NAME`. The viewer admits only that account's `/image/fetch/` path for images. Missing or malformed values leave Cloudinary disabled. Never set the signing secret on the frontend. The companion API's Cloud Files guide documents signing credentials, approved public source directories, quotas and rollout checks. Existing revisions require an explicit edit to use prepared image URLs.

## Validation checklist

- The app can authenticate using the public Supabase configuration.
- Server-only operations reject requests when their secret is missing.
- Browser bundles and responses contain no server-only value.
- Redirect and webhook URLs match the current environment.
- Stripe test environments use only test keys and test price IDs.
- E2E credentials point to a disposable non-production account.
