# Development Guide

## Prerequisites

- Node.js 22.x, as declared in `package.json` and used by CI and Vercel.
- npm for the commands documented below.
- Access to the required Supabase project and any external services needed by
  the feature being developed.

## Local setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

The application listens on `http://localhost:3000`. The external orchestration
API defaults to `http://localhost:3001` where a feature provides that fallback.
See [Environment variables](ENVIRONMENT_VARIABLES.md) before exercising auth,
database, payments, email, integrations, or authenticated E2E tests.

Finder requests from the browser use the authenticated same-origin
`/api/finder/**` route. The web server forwards only the signed-in user's token
to the configured API server (`API_SERVER_URL`, falling back to
`NEXT_PUBLIC_API_SERVER_URL`); both servers must be running to load saved
lists or search. A `401`/`403` from the backend remains an access error, not an
empty list. The saved-list sidebar itself reads from Supabase under the user's
session.

Finder saved-list names are sent as top-level `name`, not `campaign_name`.
Lists without a segment are still site-owned. The forward migration
`20261117120000_finder_saved_list_site_read.sql` makes authenticated SELECT
depend on the list's own site and licensed membership instead of segment links,
while preserving existing write and location guards. It was applied to Makinari
(`rnjgeloamtszdjplmqxy`) on November 17, 2026. That site-only policy did not
respect `restrict_to_assigned_only`; use the forward ownership correction
`20261117203000_finder_list_ownership.sql` as well, not the site-read migration
alone. The ownership correction was applied at 20:19:58 UTC that day and verified
to deny foreign/unknown creators while accepting self-attributed access. The web
name-field and button-label fixes still require deployment.
The migration does not backfill names or start pending enrichment jobs.

Finder ownership follows Robots: assigned-only members read only rows whose
`user_id` matches their authenticated identity; site owners/co-owners and
unrestricted licensed members retain existing site access. Historical lists have
no verified creator and remain unattributed, therefore hidden from assigned-only
members. Never infer their owner from a reused query, linked segment or site owner.
The API `createQuery` change must be deployed to set the verified actor on new
rows and scope deduplication by that actor. A database migration alone cannot
make the old service-role creation handler attribute its caller.

Saved-list snapshots are invalidated on authenticated identity changes and
refreshed on focus, reconnect and every 30 seconds while enabled. RLS remains the
authority for ownership; the browser does not replace it with a user-ID filter.
ICP load/delete proxies check user-scoped list visibility before forwarding, and
rename checks a returned row so an RLS-hidden update cannot report success.

Finder autocomplete must use the account-scoped Forager endpoint with the
server-only `FORAGER_ACCOUNT_ID` and `FORAGER_API_KEY` in the API repository.
The public organization lookup can return empty results for company names even
when domain queries succeed. Autocomplete starts at page 1; this is separate
from the zero-based person-search pagination. Missing lookup configuration or
provider errors must remain visible errors, not empty suggestions. Deploy the
API-side correction as well as the web-side feedback changes.

LinkedIn person/company filters accept either bare public identifiers or valid
LinkedIn profile URLs. The web request boundary extracts `/in/<slug>` or
`/company/<slug>`, deduplicates identifiers and sends only slugs to Forager for
search, totals and saved-query creation. Invalid hosts, profile kinds or paths
stop the request instead of silently dropping the filter.

Finder lookup filters retain both selected provider IDs and draft/manual text.
Before search, totals or enrichment-query creation, names must resolve to one
exact autocomplete match. Missing or ambiguous matches stop the request and ask
the user to select a suggestion; they never become an unfiltered search. This
applies to company/person locations, industries and exclusions, skills, company
keywords, web technologies and job-posting locations/exclusions. UI-only name
fields are removed before forwarding. Saved queries hydrate editable filter state
instead of clearing lookup filters.

Local regression coverage (no provider credits or live mutations):

```bash
npm test -- --runInBand __tests__/app/people __tests__/api/finder-proxy.test.ts __tests__/app/services/finder-api-client.test.ts
```

Both `package-lock.json` and `yarn.lock` are currently checked in, and no
`packageManager` field selects one as authoritative. The documented commands use
npm, but do not update dependencies or regenerate either lockfile until the
repository owner confirms the package-manager policy.

## Record creator access (applied 2026-11-17)

The forward migration `20261117210000_records_creator_access.sql` fixes empty
draft creation for assigned-only members. Previously record RLS required the
actor's UUID inside `relations`, while `/records` creates drafts with `{}` and
the table had no creator column. Settings screen visibility does not bypass RLS.

New records receive `created_by_user_id` from `auth.uid()` in the database, so
the existing Server Action and column-level INSERT grants need no changes.
Creator attribution is immutable; clients cannot forge another creator. Existing
rows remain unattributed. Restricted members retain exact top-level UUID relation
assignments, but UUID substrings and JSON keys no longer count as assignments.
Site permissions, licensing, location and active/trash policies still intersect
the ownership policies. Service-role producers without an authenticated actor
must supply a verified creator at insertion if the record should be self-owned;
never infer one from the site owner. Creator updates are denied even to privileged
writers.

This migration was applied to Makinari (`rnjgeloamtszdjplmqxy`) with explicit
approval at **2026-11-17 21:01:37 UTC**, using the canonical schema repository's
ignored credentials over mandatory TLS. Independent verification confirmed exact
history, the creator default/trigger, four restrictive policies, allowed empty
self-attributed records and denied foreign/unknown creators. All 25 historical
rows and unrelated guards were preserved. No production business DML, application
deployment or Git commit/push was performed. See the canonical schema repository's
`supabase/validation/20261117_records_creator_access.md` for transport and test
limits. Local PostgreSQL validation is not a production browser test:

```bash
npm test -- --runInBand __tests__/records/creator-access-database.test.ts __tests__/records/record-actions-security.test.ts __tests__/records/record-diagram-migrations.test.ts __tests__/records/trash-database.test.ts
```

## Available scripts

The exact script definitions live in `package.json`:

```bash
npm run dev
npm run dev:webpack
npm run lint
npm run lint:fix
npm run typecheck
npm test
npm run test:watch
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:validate
npm run test:e2e:report
npm run agent:verify
npm run test:magic-links
npm run test:api-invitations
```

`npm run build` and `npm run start` also exist, but do not run a build as routine
validation unless the task or release process explicitly requires it.

`npm run typecheck` generates Next.js route definitions and checks all authored
TypeScript, including tests, without building the application. Strict checking
remains enabled. The ES2018 target matches the modern browsers supported by
Next.js 16; JavaScript bundling remains Next.js's responsibility.
Production builds use Next.js's default type-error gate; do not restore
`typescript.ignoreBuildErrors` to bypass it.

ESLint loads the Next.js and TypeScript rule sets from `eslint.config.mjs` and
includes authored tests. It excludes generated output, not application modules.
The repository has existing lint debt; targeted `npx eslint <changed-files>`
separates touched code from unrelated findings. Do not disable rules or exclude
source files to make a check appear clean.

The TypeScript and compiler-contract CI workflow runs without database, payment,
or browser credentials. Its Server Action regression test invokes the installed
Next.js compiler because the normal Jest transform skips Server Action export
validation.

There are no `db:migrate` or `db:seed` npm scripts.

## Collection empty states

Use the shared `EmptyState` with `variant="fancy"` for a main collection, or
`EmptyCard` for a bounded panel. For a full collection, use `workspace-collection`
on the page and let the results column fill the space under the toolbar. Use
`flex-1` on `EmptyState` or `fill` on `EmptyCard` to center within that space;
the page reserves room for the mobile dock when it is visible.
Keep creation in the existing page header or
toolbar, not inside the empty component. One or two sentences should explain
what belongs in the collection and, when relevant, what must be configured first.
Distinguish a confirmed empty collection from no matches and from a loading,
permission, or read error. Keep recovery actions, such as clearing a filter or
retrying a failed read, available where they are useful.

## Test layout

- `__tests__/**/*.test.ts?(x)` — Jest tests selected by `jest.config.js`.
- `tests/*.yaml.spec.ts` — generated Shiplight/Playwright test files.
- `tests/**/*.test.yaml` — source Shiplight YAML scenarios.
- `tests/agent/` — agent verification cases and runner support.
- `specs/` — behavioral specifications and coverage reports.

Jest defaults to jsdom and `jest.setup.js` installs global mocks, including
navigation, images, and fetch behavior. Node-only suites should declare
`@jest-environment node`; tests that need real fetch semantics must replace the
global mock deliberately.

The Stripe idempotency suite uses an isolated SDK transport and the current
claim/complete/fail delivery contract. It does not connect to a database or run
cleanup SQL. Any future live database test must be a separately authorized,
disposable-target suite, not part of the default Jest command.

Run a focused Jest test:

```bash
npm test -- --runInBand __tests__/path/example.test.ts
```

Run the complete Jest suite:

```bash
npm test -- --runInBand
```

Authenticated E2E setup requires explicit target/site configuration and dedicated
account credentials. The default E2E command selects a read-only smoke, not CRUD.
See [E2E execution and evidence](E2E_TESTING.md) for suites, environment gates,
fixture requirements, reporting commands and known blockers.

Shiplight CRUD suites create, update, and delete real records. Run E2E or agent
verification only against an explicitly approved disposable target. Generated
`*.yaml.spec.ts` files should not be edited by hand.

## Toolbar buttons

The workspace TopBar row, secondary toolbars, and Apps launcher share
`--workspace-header-height` (64px) in `app/globals.css`. Use `--topbar-height`
for the effective top inset: it includes the optional desktop breadcrumb row
and is zero in artifact layouts without a TopBar. Use the shared header token
for fixed-height toolbars, their loading states, and the space they reserve.
Use it as a minimum for toolbars whose contents can grow or wrap.

`StickyHeader` handles layout, not whether a button's label is visible.
Use `Button` for labeled actions and `ToolbarIconButton` for individual icon-only
actions with a tooltip. For a whole contextual group, use `ToolbarActionGroups`
or a deliberate `data-toolbar-icon-actions` scope. That scope compacts only
named buttons that already supply an icon; it does not guess icons from labels.

## Change workflow

1. Inspect adjacent implementations and tests before editing.
2. Confirm framework behavior in `node_modules/next/dist/docs/` before changing
   Next.js APIs or conventions.
3. Keep the change within one feature boundary when possible.
4. Add or update focused regression tests.
5. Run the focused test, then lint the changed files or repository.
6. For schema changes, follow [Database migrations](DATABASE_MIGRATIONS.md).
7. For auth, payments, public data, file proxying, or service-role changes,
   complete the checklist in [Security](SECURITY.md).
8. Update documentation when commands, configuration, routes, or invariants
   change.

## Coding conventions

- Code, comments, prompts, and user-facing UI are English.
- The project uses TypeScript with strict mode and the `@/*` path alias.
- Tests use Jest and ES module-compatible imports.
- Reuse existing UI components and `app/components/ui/icons.tsx`; do not add
  direct `lucide-react` usage.
- Keep files below 500 lines by extracting cohesive helpers, components, or
  hooks.
- Do not replace real backend behavior with mock API responses. Test doubles
  belong in tests and must model the real contract.

### Persisted date filters

Orders stores `{ startDate, endDate, preset }` under its existing site-scoped
`orders-date-range:<siteId>` key. The shared picker callbacks include the selected
preset as their third argument; calendar selections emit `custom`, even when the
dates happen to match a relative preset. Preserve this argument when caching a
filter instead of inferring its meaning from date equality.

`usePersistentDateRange` restores relative bounds using the current local day and
locale, refreshes them at midnight and on tab focus/visibility, and gates data
requests until restoration completes. The default is 30 inclusive days. Custom
and legacy date-only ranges remain fixed; clearing stores `null`. An old saved
range needs an explicit preset selection once to become relative. Reuse this
hook and `lib/dates/date-range-presets.ts` when adding persistence to other screens;
response caches such as SWR do not persist filter selection by themselves.

### POS order selection

The POS picker restores complete, site-scoped order snapshots from its existing
IndexedDB catalog cache without calling the general order-detail action. Open-order
reads include line IDs, stored unit prices, modifier metadata and parent links.
Legacy description-only snapshots prefill customer and order fields. Selecting an
existing ID enables the payment dialog immediately; its preparation state blocks
confirmation until `getPosOrder(siteId, orderId)` returns usable lines. That
fallback uses one authenticated, RLS-scoped order query rather than loading
shipments, requestors or attribution profiles. Stored line prices use the order
currency, not the catalog item's current currency.

Order snapshots also include the applied promotion's name/code and recorded
discount. POS restores that discount without requiring a fresh redemption from
the POS-only promotion catalog, and persists it in the device session. Unchanged
existing orders keep their server-owned discount during partial/full payment,
including Shop-only or subsequently expired coupons; checkout verifies the
original customer, lines, monetary fields, recorded origin/fulfillment and commit
baseline. New or edited redemptions retain normal promotion validation. Changing
a recorded coupon or its cart/customer context requires review in Orders and an explicit POS reload
before collection; POS cannot silently collect a different promotion total.
Legacy device sessions recover the discount from their original version without
discarding unsaved edits and require an explicit order reload before payment.
Fully paid/zero-payable orders remain excluded from the POS payment picker.
Customer fingerprints compare IDs rather than picker labels. An explicit
unassigned online origin permits initial POS location assignment without losing
its discount; changing a recorded origin requires promotion revalidation. Register
authorization and the sale's canonical location constraints remain unchanged.
Older saved fingerprints are normalized from their original baseline, not from
an edited basket. Coupon input edits invalidate only the preview discount and
retain the replacement text; an explicit Clear action also empties the code.

Regression coverage: `__tests__/pos/order-promotion-hydration.test.tsx`,
`__tests__/commerce/checkout-recorded-promotion.test.ts`, and
`__tests__/pos/cart-promo-input.test.tsx` (context contracts also have focused
coverage in `__tests__/pos/recorded-promo-context.test.ts`). These tests run locally
with isolated clients and do not create live orders or payments.

Restored prices carry sale-order-item references, not trusted client currency codes.
Server checkout validates each reference against the selected site's order, uses
its persisted currency for restored overrides, and converts newly added catalog
lines into that same currency. Cart/session settlement currency remains fixed for
an existing order, including after price-list changes. Legacy sessions without
this context reload the selected order before checkout; current edited sessions
retain their changes. Cancelled historical lines do not require live catalog IDs
and cannot return to the cart. Seller display names use batched, user-scoped member
and profile reads; unresolved retained IDs display `Seller unavailable`.

Changing the order clears the previous cart immediately. A selection sequence
ignores stale responses after another selection, New Order, unmount or a site
change; incomplete loads are not persisted as ready checkout sessions. Cached
data is a UI prefill, never authorization or an authoritative payment state:
checkout retains server-side resource, pricing and payment validation. Confirmation
re-reads an existing order and compares its original snapshot (including balance
and line changes), not the edited cart. Changed orders are refreshed for review,
never silently charged. The snapshot version travels with the outbox and is
checked again on the server before checkout side effects. The recovery migration
adds durable admission and an atomic existing-order payment commit with snapshot
checks. Broader checkout and concurrent non-checkout edits still have the limitations
documented in [POS checkout recovery](POS_CHECKOUT_RECOVERY.md). Older outbox entries have no version.
Pending-sync placeholder orders stay blocked rather than falling back to stale
server data. Existing-order payment now requires connectivity to verify its state;
new-order offline checkout remains available.

The baseline also includes persisted notes and seller attribution to avoid lost
updates from another device. A note already written by the local autosave can
therefore require an explicit order refresh before payment; it is never silently
replayed with an outdated baseline. Admission and commit checks do not replace a
transaction protocol for all simultaneous order-line writers.

### POS sync error recovery

Downloaded POS snapshots remain usable without internet for the same previously
verified actor/site/role. The local permission grant is distinct from remote sync
admission: no outbox replay is allowed until online verification succeeds again.
Empty downloaded catalogs also qualify; a marker without a snapshot does not.
Offline startup, connection loss, transport failures and reconnect revocation are
covered by the POS access, local snapshot and real Chromium IndexedDB tests.

The visible POS sync loop retries pending operations and non-payment failures.
Failed collected payments use evidence-only reconciliation rather than checkout
replay. Recorded money is distinct from full checkout completion; safe isolation
and deployment requirements are in [POS checkout recovery](POS_CHECKOUT_RECOVERY.md).
Foreground collection waits only for its own checkout and required local
dependencies, not unrelated queue errors. Unresolved payments fence their own
order/attempt, never all orders. New Order rotates the cart identity without
deleting recovery aliases; identical baskets in distinct carts remain distinct
sales. Register closing still requires all collected receipts to be resolved.
Successful operations retain their synced result and clear their stored error;
catalog and order pulls clear only their own errors, including unchanged-revision
catalog checks. Unresolved failures remain visible rather than being hidden by
another operation's success. Error state and subscriptions are site-scoped.

`app/pos/local/sync-errors.ts` reports operation failures through the authenticated
`reportPosSyncError` Server Action without awaiting the report in the sync engine.
The email contains only diagnostic categories, site ID, mutation fingerprint and
attempt count, never the outbox payload or arbitrary error prose. Configure
the support mailbox, notification API access and Redis as described in
[Environment variables](ENVIRONMENT_VARIABLES.md). Recovery sends no success email.
Repeated error reports are bounded on both client and server; email reporting is
best effort and provider acceptance does not confirm inbox delivery. It is not a
durable notification queue. Checkout recovery is independent of email reporting.

Regression coverage is in `__tests__/pos/sync-engine.test.ts`,
`__tests__/pos/report-sync-error.test.ts`, `__tests__/pos/sync-policy.test.ts` and
`__tests__/pos/sync-badge.test.ts`. These tests use isolated mocks and send no emails.

### Partial site settings writes

`app/context/site-update-settings.ts` reads the latest settings for JSON merges,
then updates only the supplied fields, scoped by `site_id`. It inserts only when
the initial read finds no settings row. Never replace this with a full-row upsert:
PostgreSQL runs INSERT triggers before conflict resolution, so copying stored
resource `_license` metadata into an upsert is rejected even for owners/admins.
Keep RLS and license protections enabled. Confirm each write with returned row
identity; resource changes return the full row to publish server-enforced limits.
Printer regression tests cover the writer and a disposable local PostgreSQL
cluster under `__tests__/context/printer-settings-*.test.ts`.

Onboarding writes use the dedicated `app/components/dashboard/onboarding-progress.ts`
helper. It conditionally updates only the onboarding JSON snapshot it read, then
re-reads and merges task changes on a conflict (at most three attempts). This
prevents overlapping auto-validation and "Skip remaining" saves from erasing
completed steps while preserving explicit task reopening and RLS. It verifies
requested values in the returned row before reporting success. Regression coverage
is in `__tests__/dashboard/onboarding-progress.test.ts`,
`__tests__/dashboard/use-onboarding-validation.test.tsx`, and the disposable local
PostgreSQL suite `__tests__/dashboard/onboarding-settings-postgres.test.ts`.

### Shop delivery selection

Explicit hero/cart/checkout delivery choices are stored per seller under
`market-shop-fulfillment:<siteId>`. `useShopFulfillmentPreference` restores them
after hydration and gates automatic defaults until restoration commits. Only
manual changes write the preference: nearby-store defaults and incompatible-cart
fallbacks do not replace it. Marketplace checkout never reads a Shop preference.
The saved value is a UI preference, not authorization; allowed item methods and
server checkout validation still apply. Regression coverage lives in
`__tests__/commerce/shop-fulfillment-preference.test.tsx` and
`__tests__/shop/shop-fulfillment-cart.test.tsx`.

### Visit registration lead ownership

Both physical kiosk and buyer visit registration use `app/visits/visit-lead.ts`
when a new customer record is needed. The helper reads `sites.user_id` for the
target site using the authenticated, RLS-scoped client and sets the required
`leads.user_id` from that row. Never substitute the kiosk operator, buyer account,
or a client-provided owner ID. Buyer identity remains in `buyer_user_id`; existing
lead ownership is unchanged. Missing or unreadable site owners stop creation with
a safe error. No schema change or service-role fallback is needed for this fix.
Regression coverage is in `__tests__/visits/lead-registration.test.ts`:

```bash
npm test -- --runInBand __tests__/visits
```

## Settings loading states

Settings uses the theme's `background` for the workspace canvas and `card` for
form cards, tables and card-shaped loading states. Use `SectionCard` for new form
surfaces. Keep QR backdrops white for scanning and preserve semantic status colors.

Settings hydration selects a form/list skeleton for the active tab instead of
rendering placeholders for every section at once. Tender settings use dedicated
portal and policy form-card skeletons, with no nested sticky toolbar. Auxiliary
settings loads reuse `app/components/settings/settings-loading.tsx` for list,
table, field and card shapes. Loading announcements are accessible without visible
loading paragraphs; error and empty states remain distinct. Save/connect/upload
button progress labels are not initial data-loading placeholders.

Regression suites: `__tests__/app/settings/settings-skeletons.test.tsx`,
`__tests__/components/settings/loading-skeletons.test.tsx`, and
`__tests__/procurement/portal-settings-ui.test.tsx`.

## POS checkout latency regression checks

The payment dialog preloads the active register read for up to 15 seconds,
scoped to the actor, site, location, cart and permission generation. Submission
overlaps that read with existing-order balance verification. Register setup and
dialog closure discard the hint; it is not server authorization. The checkout
server still validates the register shift, location, caller and order version.

Register closing invalidates hints through a synchronous, site-scoped storage
revision while holding the same browser lock as payment admission. Reads started
before or during closing cannot be reused afterward, including late responses or
ambiguous close failures. Unavailable revision storage disables speculative reuse;
failure to publish invalidation prevents closing. This coordinates tabs of the
same browser, not other devices or already-loaded older client versions.
Failed speculative reads are discarded or replaced by one fresh read on the
first submission; payment mutations are never retried by this mechanism.

After durable local acceptance, the dialog closes and confirmation runs in the
background. Payment receipts print immediately after durable local acceptance,
marked "PAYMENT CONFIRMATION PENDING" with a local reference rather than a server
order number. Confirmation skips the receipt; kitchen deltas still require the
server result. A cross-tab, persisted per-payment claim prevents automatic
receipt replay after cleanup retries, reloads, or partial hardware writes.
Uncertain/skipped prints require explicit manual reprint. Automatic POS printing
reconnects previously bound USB/Bluetooth hardware without permission prompts;
unavailable printers are skipped without failing checkout or opening system print.
Automatic writes to the same hardware are serialized without delaying checkout.
Manual printing retains its explicit errors and system-print behavior.
A pending local payment must not be presented as paid. Existing-order verification
can still delay acceptance. Measure live latency separately from these offline
regression tests:

```bash
npm test -- --runInBand __tests__/pos/payment-register-preflight.test.tsx __tests__/pos/register-preflight-close.test.tsx __tests__/pos/register-payment-queue.test.ts __tests__/pos/use-pos-checkout-preparation.test.tsx __tests__/pos/checkout-feedback.test.ts
```

## POS order picker local feedback

The POS order dropdown observes committed Dexie order/outbox writes (including
other tabs), independently of sync counters and customer reads. Payments appear
as pending or requiring review and cannot be selected for another collection.
This display overlay never reduces the authoritative cached balance. Confirmed
full payments hide stale open-order snapshots; partial payments wait for the
server receipt and balance. Matching receipt IDs retire the overlay so later
refunds or added items remain visible. Rejected/cancelled attempts restore an
existing order; rejected uncreated drafts disappear without deleting queue history.

Offline regression coverage:

```bash
npm test -- --runInBand __tests__/pos/order-picker-projection.test.ts __tests__/pos/order-picker-changes.test.ts __tests__/pos/order-picker-payment-ui.test.tsx __tests__/pos/use-pos-catalog.test.tsx
```

## Before handing off

- Review the diff for unrelated edits and accidental secret exposure.
- Report which tests and checks ran, including failures that predate the change.
- Do not commit, pull, push, deploy, apply remote migrations, or run a build
  unless explicitly requested.
- Do not run E2E or agent verification against an unspecified environment.
