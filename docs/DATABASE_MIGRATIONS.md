# Database Migrations

Supabase schema and authorization changes are stored as forward-only SQL files
in `supabase/migrations/`.

## Repository constraints

- Migration names use a sortable timestamp prefix:
  `YYYYMMDDHHMMSS_description.sql`.
- The repository does not currently contain a Supabase local `config.toml`.
- `package.json` does not define migration or seed scripts.
- The checked-in directory is not a complete database bootstrap history; core
  tables predate the migrations currently present.
- Applying SQL to a remote project is an external mutation. Never apply a
  migration without explicit approval and confirmation of the target project.

## Creating a migration

1. Inspect the latest migrations and the current remote schema before assuming
   a table, policy, function, or index exists.
2. Choose a timestamp later than every existing migration.
3. Wrap related changes in `BEGIN;` and `COMMIT;` when PostgreSQL permits.
4. Make rerunnable DDL explicit with `IF EXISTS` or `IF NOT EXISTS` where that
   behavior is safe. Do not hide incompatible schema states.
5. Add constraints and indexes that enforce the business invariant, especially
   for money movement, idempotency, ownership, and concurrent claims.
6. Update grants and RLS policies in the same migration as the protected
   object.
7. Add focused Jest contract/regression tests for security-sensitive SQL.

Never edit a migration that may already have been applied. Add a corrective
migration with a later timestamp.

## RLS checklist

For every new Data API table:

- Enable RLS.
- Revoke unintended access from `PUBLIC` and `anon`.
- Grant only required operations to `authenticated`.
- Define policies scoped to `auth.uid()` and the relevant site membership.
- Test owner/manager access, ordinary member access, anonymous denial, and
  cross-site denial.
- Decide explicitly whether the service role needs access.

Do not encode administrative access as `auth.jwt() ->> 'role' = 'anon'`.
`anon` represents unauthenticated access.

## Function checklist

For privileged PostgreSQL functions:

- Use `SECURITY DEFINER` only when required.
- Set `search_path = public, pg_temp` and schema-qualify sensitive references.
- Validate actor identity and resource ownership inside the function, or revoke
  execution from all browser-facing roles.
- Revoke default execution before granting the minimum required role.
- Lock rows or use conditional updates for concurrent state transitions.
- Return only the data required by the caller.

Recent hardened migrations in `supabase/migrations/` provide examples for
payout authorization, Stripe delivery claims, settlement effects, public
document tokens, quotation claims, and record access.

## Verification before application

- Review SQL for destructive operations, long locks, table rewrites, and
  backfill cost.
- Check all referenced columns, constraints, functions, and policies against the
  target schema.
- Verify the migration order and filename uniqueness.
- Run relevant Jest tests. Many migration tests inspect SQL source and do not
  prove that PostgreSQL accepts or executes it.
- Test the migration in an isolated or local database using the team's approved
  Supabase workflow.
- Plan rollback or a forward corrective migration before production rollout.

## After application

- Confirm the migration is recorded once in the target environment.
- Verify RLS and grants using non-privileged identities.
- Exercise both allowed and denied application paths.
- Monitor database and application errors for the affected flow.
- Regenerate `lib/types/database.types.ts` using the team's established process
  when schema-facing TypeScript types changed.

Document the exact deployment command only after the repository has a canonical,
checked-in workflow. Until then, do not copy ad hoc dashboard or CLI commands
into automation.

## Records multiple-link authoring

For the separate Records sidebar ordering feature, see
[Sidebar category order](RECORD_SCHEMA_REPAIR.md#sidebar-category-order).
`20261216235000_record_category_sidebar_order.sql` is a forward migration.
The migration checks the actual category write/version trigger bindings and bodies
and requires category RLS. It uses the original `records-trash:` site lock; do
**not** install the blocked November concurrency migration as a prerequisite.
Contended category rows produce a conflict instead of waiting while holding the
site lock. No backfill or policy change is required. A read-only catalog check on
Makinari (`rnjgeloamtszdjplmqxy`, 2026-12-17 UTC) matched the original guards;
the sidebar column, RPC and history entry were absent at that check.

**Shared Makinari rollout, verified 2026-12-17 at 01:19:38 UTC:** `20261216120001`
(Chat pending count), `20261216235000` (sidebar order) and `20261217010000`
(multiselect) committed together with their exact SQL in migration history, after
a rolled-back rehearsal. A fresh TLS connection verified all three source hashes,
both Chat function bodies, sidebar RLS and grants, both Records capability checks
as `authenticated`, and denials for identity-less Chat and reorder calls. No
business rows were written; the blocked Records lock/bulk-trash and HR bridge
migrations were not applied. These checks do not establish signed-in browser
acceptance or a live Chat latency improvement. On another target, recheck all
prerequisites instead of replaying this release by date.

Hover-to-nest in the Records sidebar is a **separate** rollout:
`20261217020000_record_category_reparent.sql` follows `20261216235000` and is
not included in the verification above. Install it before releasing the nesting
UI; verify that a permitted same-site move persists, and that stale versions,
inaccessible targets and ancestor-to-descendant moves are rejected. See
[Sidebar category order](RECORD_SCHEMA_REPAIR.md#sidebar-category-order).
On December 17, 2026, a read-only function lookup on the shared Makinari target
confirmed the sibling reorder RPC was present and the new reparent RPC was not.

The category document header has a separate migration,
`20261217030000_record_category_presentation.sql`, for cover presets and comments.
It is not required for the title, notes, subpage links, or existing category icon.
See [Category pages](RECORD_SCHEMA_REPAIR.md#category-pages). Do not infer a
remote rollout from the migration file or from local PostgreSQL tests.
On December 17 a read-only catalog check on shared Makinari found the notes
column but no `cover_preset`. Keep `records_presentation_private` outside the
Data API's exposed schemas. Where the reviewed bulk Trash implementation is
already installed, the migration extends its dependency check to include the
category-owned comments. Do not apply the old bulk Trash migration after this
one without reconciling its foreign key allowlist first.

Deploy the Records prerequisites in order: `20261211220000` (cardinality),
`20261211221000` (UUID identity and history), then `20261211222000` (authoring
gate). The history RPC is used for **single and multiple** link histories, so
deploy the UUID/history migration before the application. No remote application
of these migrations is implied by their presence here.

Verify `SELECT public.records_many_links_ready_v1()` returns `true` as
`authenticated`, and check the same no-argument RPC through the target Data API.
A missing/stale API schema, denied request, or incomplete database contract
keeps multiple-link authoring unavailable; single-link authoring does not need
the probe. The gate verifies the reviewed function bodies and enabled trigger
bindings, including the schema/record write guards. If a future migration
changes these contracts, update the gate in a forward migration and rerun
`npm test -- --runInBand __tests__/records/many-link-capability-postgres.test.ts`.
Do not force a ready flag or bypass a disabled guard.

The separate [Records multiple selections](RECORD_SCHEMA_REPAIR.md#multiple-selections)
option requires `20261217010000_records_multiselect.sql` after this stack. It
updates the existing field compatibility and readiness checks without rewriting
records. Verify both `records_many_links_ready_v1()` and
`records_multiselect_ready_v1()` as `authenticated` before rolling out the app.

## Workspace screen scope (local only)

`20261123233000_workspace_screen_scope.sql` adds a stable `SECURITY INVOKER`
function with an empty search path. It accepts only a site UUID, derives the
actor from Auth and returns the actor's own screen metadata, not customer rows.
Only `authenticated` receives execute; Supabase anonymous accounts are denied.
It does not change table policies, membership data, roles or other RPCs. Installed
dependencies include effective site roles, archival, licensing, `blocked_screens`
and the global location-restriction predicate.

Apply this migration only after separate approval of the target, then roll out
the app. Without it the early inbox and [workspace list previews](WORKSPACE_SCREEN_STARTUP.md) remain disabled. In staging,
compare cold/warm selector `Server-Timing`, Auth requests per page opening,
time to first inbox row and denial/revocation behavior using dedicated accounts.
The isolated PostgreSQL test and browser-state Jest coverage do not measure
production latency or deploy the migration.

## November 20, 2026 contention candidates

The two contention changes have different rollout states:

- **Blocked, not applied:** `20261120232000_records_lock_concurrency.sql` proposes replacing site-wide serialization
  of ordinary Records writes with a shared lifecycle fence and a per-record
  content fence. Preserve worker retries and paired revisions; see the
  [Records compatibility gates](RECORDS_LOCK_CONCURRENCY_REPORT.md).
- **Applied to Makinari on November 20 at 22:28:56 UTC:**
  `20261120232100_messages_lock_order.sql` orders parent locks before inheritance
  and summary writes. Its exact-source history and installation were verified
  independently; see the [message locking report](MESSAGES_LOCK_ORDER_REPORT.md).

Both pin audited baselines. The Records candidate failed broader scalability and
caller-compatibility review and must not be applied unchanged. New
`40001`/`55P03` conflicts are intentional, not evidence that writes succeeded;
callers must roll back and retry safely. Do not apply them merely to deploy the
independent [Projects cache/UI changes](PROJECTS_PERFORMANCE_2026-11-20.md).

## Private instance approval conversations (not applied)

`20261120060000_connector_review_conversations.sql` adds a review destination;
it does **not** change the meaning of `connector_action_approvals.conversation_id`.
The latter is immutable channel provenance, and remains NULL for instance requests.
For the authenticated approval API, the service-only left embed on the existing
site-scoped approvals SELECT is `connector_approval_review_links(review_conversation_id)`.
The `approval_id` PK/FK makes this a nullable to-one object, not an array. An
equivalent batched query selects `approval_id,review_conversation_id` from the
mapping for the already authorized approval IDs. Do not expose mappings directly
to the browser. For a channel approval the destination is the original conversation;
for an interactive approval it is the separate UUID, never a synthetic ID.

The request RPC creates or reuses one real row per site, instance, original owner
and runtime-selected agent, in the same transaction as proposal admission. The
row has a generic title, a reserved `internal_review` channel (also in
`custom_data.channel` for legacy Web filters), and no visitor, lead or messages.
`last_message_at` records request activity for the normal list's sort. The private
action, arguments and result never enter generic conversation metadata. Existing
policies still apply. An additional restrictive policy requires the original
instance ownership to still match, and current connector site access. A reader
must be that owner, or a manager with current effective use of a represented,
enabled connector. This is permission to see the generic container, **not** to
approve an action. Per-request validation and the manager decision RPC remain
mandatory. Normal workspace chat permissions are not broadened.

**Rollout gate:** deploy and test exclusions in every customer-facing service-role
query, assistant/channel host and dispatch path **before** allowing the migration
to create any rows. RLS cannot protect a BYPASSRLS query. For PostgREST channel
reads use `channel.is.null,channel.neq.internal_review` as an OR condition;
`neq` alone would silently hide legacy NULL channels. Coordinate the linked-reader
API and UI release as well: readers that require the new relation cannot operate
against an old schema. Inspect target trigger, grant, FK and realtime configuration
first, and pause affected writes in a maintenance window. The SQL aborts if
`internal_review` was already in use or the expected enabled workflow webhook
trigger has drifted. No linked environment was inspected or modified here.

Existing **pending, unexpired** interactive requests get a link only when the
original site, instance owner, active prompt agent and same-site connector can be
verified. Invalid/stale, terminal, expired and channel approvals are untouched;
the migration neither reissues requests nor reopens them on replay. If an
interactive request has no valid mapping, do not fabricate a conversation.
Ordinary conversation webhooks keep their dispatcher; review events skip it, and
even service-role `messages` writes to review threads fail. Browser roles lose
table-level `TRIGGER`, `TRUNCATE` and `REFERENCES` on conversations and `TRIGGER`
on messages: those rights bypass row boundaries (respectively executable triggers,
bulk wipes and hidden-ID FK probes). Ordinary row CRUD and existing FKs remain.

Disposable PostgreSQL tests (socket-only, no configured database URL):
`npm test -- --runInBand __tests__/connectors/review-conversations-postgres.test.ts __tests__/connectors/connector-approval-postgres.test.ts`.

## Record diagram save ambiguity

`20261117223000_record_diagram_trash_guard_ambiguity.sql` corrects the
`guard_trashed_record_diagram_write()` trigger function. Its old `source_id`
variable conflicts with `records.source_id`, causing canvas saves to fail with
`column reference "source_id" is ambiguous`. The correction uses distinct
variable names and qualified columns, preserving trash locks, read-only guards,
existing triggers and execution restrictions. No saved content is rewritten.

Applied with explicit approval to Makinari (`rnjgeloamtszdjplmqxy`) on November
17, 2026 at **22:51:18 UTC**, using ignored credentials from the canonical
`makinari-db-scheme` repository over TLS. Independent verification at **22:51:20
UTC** confirmed one exact-source history entry, the exact corrected body, unchanged
owner/ACL/security configuration and all three enabled triggers. No business DML
or unrelated migration was executed. Canonical and web migration copies match.
See the canonical repository's
`supabase/validation/20261117_record_diagram_trash_guard_ambiguity.md` for evidence
and remaining browser-validation limits.

Regression coverage reproduces the error and verifies the repair, active writes,
trash denial, restoration and restricted execution in disposable PostgreSQL:

```bash
npm test -- --runInBand __tests__/records/record-diagram-trash-guard-postgres.test.ts __tests__/records/record-diagram-migrations.test.ts
```

## Sale order attribution recovery

`20260917220000_sale_order_attribution.sql` backfills the creator before creating
its immutability trigger. If that trigger is already installed, replay can fail
with `P0001: created_by_user_id is immutable` when a POS creator is still null.
This is an existing/partially installed schema or replay scenario, not the normal
first installation. Do not weaken the trigger to allow arbitrary null-to-user
changes, and do not edit the historical migration.

The self-contained forward correction is
`supabase/migrations/20260929224000_repair_sale_order_attribution.sql`. It:

- completes missing attribution columns, indexes, and guards;
- takes an exclusive order-table lock, removes only the two attribution triggers,
  fills missing historical values, and restores the original guards in one
  transaction;
- preserves non-null attribution, restricts backfills to same-site sales/leads,
  and never infers a storefront creator or seller from site ownership;
- retains historical POS cashiers even if they are no longer active members;
  runtime validation remains unchanged;
- leaves RLS, foreign keys, unrelated triggers, and grants in place.

### Operator recovery procedure

1. Confirm the target project and obtain approval before executing remote SQL.
   Inspect its attribution columns, foreign keys, indexes, trigger definitions,
   and `supabase_migrations.schema_migrations` entry for `20260917220000`.
   `IF NOT EXISTS` does not validate incompatible pre-existing definitions.
2. Schedule a maintenance window and pause related writes, including sales/lead
   tenant reassignment. The exclusive lock blocks order reads and writes until
   commit. Lock acquisition times out after five seconds rather than waiting
   indefinitely; review the backfill size before running it.
3. Execute the **complete corrective file** using the approved database-owner
   workflow. Do not run its trigger-removal statements separately. A failure
   rolls back both the data changes and trigger changes.
4. Verify all attribution objects exist, both guards are enabled, populated
   creators remain immutable, and seller/requester validation still rejects
   invalid writes. Audit skipped cross-site links and existing invalid non-null
   attribution separately; this repair does not overwrite historical values.
5. Reconcile migration history using the approved Supabase workflow only after
   schema and data verification. A runner blocked at the original timestamp
   **cannot reach this later correction automatically**. If recovery was applied
   out of order, account for both timestamps before resuming chronological
   migrations. History repair only changes tracking; it does not execute SQL.
   Do not blindly rerun the original: its unconditional updates can still fail
   runtime validation for historical inactive sellers.

The PostgreSQL regression suite is
`__tests__/commerce/sale-order-attribution-migration.test.ts`. It starts a new
socket-only cluster and never uses a configured database URL. Run it with
`npm test -- --runInBand __tests__/commerce/sale-order-attribution-migration.test.ts`.
It uses `/opt/homebrew/opt/postgresql@17/bin` by default; set
`ATTRIBUTION_TEST_PG_BIN` to another local PostgreSQL binary directory if needed.
The live cases are explicitly skipped when those binaries are unavailable.
