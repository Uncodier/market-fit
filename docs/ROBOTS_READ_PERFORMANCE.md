# Robots read policy candidate A — applied

Applied to shared Makinari at **2026-11-26 19:50:51 UTC**, atomically with the
Chat/Tasks membership optimization. Exact canonical/web source history was
verified independently. A rolled-back production rehearsal preserved the exact
restricted actor instance IDs; an independent post-commit read confirmed the same
set. This remains a narrow duplicate-check removal, not the broader ownership
optimization. Browser acceptance and sustained performance remain unverified.

## Exact scope

`20261126195001_bound_robot_read_permissions.sql` changes only the `USING`
expressions of the restrictive, authenticated SELECT policies named
`instance_ownership_select` on `public.remote_instances` and `public.instance_logs`.

- Instances retain `instance_row_access(site_id,user_id,created_by)`. That exact
  deployed helper already requires `user_can(site_id,'select') IS TRUE`; the
  duplicate outer capability call is removed.
- Logs retain the invoker-scoped `EXISTS` read of a visible same-site instance.
  The parent's restrictive ownership helper already requires that site's read
  capability. The duplicate log capability call is removed, not the parent read.
- Parent ownership, attribution, licensing, location/procurement policies, grants,
  triggers, writes and all other child-table policies are unchanged. No functions,
  indexes, data, roles or settings are replaced. No authorization cache is added.

This migration excludes broader ownership optimization. The subsequent
`20261126201001_bound_robot_membership_sets.sql` was applied at **20:08:58 UTC**;
see [Workspace RLS completion](WORKSPACE_RLS_COMPLETION.md) for its separate
authorization checks, tests and unchanged asset-summary RPC verification.

## Read-only deployed catalog evidence

On **2026-11-26 at 19:46:26 UTC**, catalog queries against linked Makinari
(`rnjgeloamtszdjplmqxy`) ran inside `BEGIN READ ONLY` with a ten-second statement
timeout, `search_path=public,pg_temp`, and `transaction_read_only=on`, then rolled
back. Transport used the approved session-pooler helper with TLS certificate and
hostname verification. The main agent independently confirmed the same function
and policy fingerprints through Supabase MCP. No business rows were queried or
remote migration executed by this candidate's validation.

Exact `md5(pg_get_functiondef(...))` values:

| Function | Fingerprint |
| --- | --- |
| `instance_row_access(uuid,uuid,uuid)` | `469ebb69538fec7b383716b16bdf7f30` |
| `user_can(uuid,text)` | `1787c52b61c973bcc26917af2a1a4137` |

Both are owned by `postgres` and SECURITY DEFINER. The former has an empty search
path and EXECUTE for postgres/authenticated/service_role; the latter has
`search_path=public,row_security=off` and EXECUTE for postgres/anon/authenticated/
service_role. The migration checks the complete exact definitions, owner and ACL,
not a substring that merely mentions `user_can`.

Exact `md5(pg_get_expr(polqual,polrelid))` under the pinned search path:

| SELECT policy table | Fingerprint |
| --- | --- |
| `remote_instances` | `be82d41441bf05123e4f35aa4de49004` |
| `instance_logs` | `0800e622235ecc7f86cb09c354068553` |

Both tables are ordinary tables with RLS enabled, FORCE RLS disabled. Both target
policies are restrictive SELECT, authenticated only, with no explicit WITH CHECK.
Existing location, anonymous and procurement guards and permissive access policies
were observed; none is changed. Role OIDs are resolved on the target, not hardcoded.

## Fail-closed installation and rollout gates

The transaction acquires both table policy-DDL locks before catalog checks and
aborts for missing or changed prerequisites. `lock_timeout=2s` bounds each lock
wait; `statement_timeout=10s` bounds each statement. No table scan or rewrite is
performed. ACCESS EXCLUSIVE locks briefly block reads and writes, so schedule
installation with attention to active transactions. These are not a ten-second
whole-transaction deadline.

Serialize schema deployment: these table locks do **not** fence a concurrent
privileged `CREATE OR REPLACE FUNCTION`. A concurrent helper deployment is outside
the migration's locking guarantee. Exact definition fingerprints intentionally fail
closed on formatting/deparser or ACL changes too; do not loosen them without a
fresh target review. A replay rejects the already-changed policy baseline.

The canonical copy matches the applied web migration. Explicit target approval,
fingerprint checks, canonical mirroring and exact-source history preceded commit.
Continue checking real sessions, logs/direct instance URLs and production query
telemetry. Reversion requires a reviewed forward migration restoring just the two
previous predicates, not editing applied history.

## Local differential PostgreSQL evidence

```bash
REQUIRE_REAL_POSTGRES=1 REPORT_ROBOTS_CALLS=1 npm test -- --runInBand __tests__/robots/read-rls-postgres.test.ts
npx eslint __tests__/robots/read-rls-postgres.test.ts __tests__/robots/read-rls-postgres-fixture.ts
```

Result: **21 new tests passed**. A combined run with
`__tests__/robots/instance-ownership-rls.test.ts` passed **75 tests in two suites**
with no skips (30.495 seconds). Targeted ESLint and `git diff --check` passed.
An initial combined run exceeded the shell tool's 30-second execution limit;
its disposable cluster was cleaned up and the complete background rerun exited 0.

The suite uses the existing socket-only PostgreSQL harness; no configured database
URL is consumed. The new fixture reuses the existing real capability/licensing
function chain read-only, installs the historical ownership migration, and matches
the deployed helper ACL. Existing shared fixture files are not modified.

Differential tests compare before/after exact IDs and filtered totals for owners,
co-owners, admins, unrestricted/assigned/null-flag members, inactive/pending/disabled/
unlicensed/lapsed/archived actors, outsiders, missing identity, anon and service role.
They include fresh revocation, same-site hidden parents, cross-site/missing/null
parents, independently hidden parents, attribution, allowed/denied writes, unchanged
non-target catalog objects, fail-closed fingerprint drift, replay and a real
contended-lock timeout with atomic retry.

Real PostgreSQL function execution counters, without modifying the pinned helpers,
showed this synthetic site count returning two rows throughout:

| Query | `user_can` before → after | `instance_row_access` before → after |
| --- | --- | --- |
| Instances count | 6 → 4 | 4 → 4 |
| Logs count | 14 → 4 | 4 → 4 |

These are execution-count evidence, not production latency, a full Supabase schema
replay, or browser acceptance. Deliberately permissive synthetic base policies make
the restrictive ownership guards independently observable. Other restrictive
parent hiding is represented synthetically; the fixture does not replay every
deployed procurement policy. Real licensing/capability functions are used, but
the entire evolving dependency graph is not fingerprinted by this narrow migration.

No business DML, Git publication, dependency update, production build, application
deployment or unrelated working-tree edit was performed for this correction.

## Conversation stuck loading — December 13, 2026 (frontend fix, not deployed)

A successful history GET can still leave the message skeleton on screen. Files
used to register a fetcher-less SWR observer before the lazy chat mounted. The
chat's mount effect then called `mutate()` on the same key. With SWR 2.4.1 this
invalidated the pending request and notified the first observer, which had no
fetcher to replace it. The successful response was discarded.

The chat now owns its initial history read. Files loads its own authorized
receipts and receives changes from the chat without subscribing to its cache
key. The first 100 rows, keyset pagination and user-scoped RLS are unchanged.
Realtime patches arriving during a cold read are applied to the received page,
not used as a replacement for history. A cold read that fails or exceeds 15
seconds offers a read-only retry; denial does not show old messages or a retry
button. Neither case submits a new assistant turn.

Run `npm test -- --runInBand __tests__/components/simple-messages-view/history-startup.test.tsx`
and `node --test scripts/e2e/robots-lazy-history-browser.test.cjs`. The latter
uses real React, SWR and the PostgREST query builder in WebKit and Chromium,
with intercepted requests and no credentials. Both engines reproduced the
original stuck state and rendered the saved row after the frontend fix. This
is not an authenticated production browser check or a database migration.

## Lazy conversation executions — December 15, 2026 (local change)

The first history page is not just conversation text. Six of 130 first-page
GETs in one 24-hour gateway sample hit PostgreSQL statement timeouts on three
instances. A reconstruction of the largest affected page was about 4.57 MB of
uncompressed JSON: 2.27 MB in tool results and 2.16 MB in user-action recovery
checkpoints, versus 30 KB of message text and no screenshots. These are not
wire bytes, and a smaller page also timed out: payload size does not explain
all database latency or establish an RLS bottleneck.

- The chat reads the `instance_log_history` security-invoker view for both its
  latest 100 rows and older `(created_at,id)` cursor pages. The database returns
  full conversation text, lightweight tool headers and a checkpoint-presence
  marker instead of the recovery transcript. Raw arguments, results and images
  are not columns of that view. The stored logs and recovery workers are unchanged.
- The process header and final answer render without a detail read. Expanding a
  process loads its public tool details in batches of up to eight exact row IDs
  within the active site and instance. Further batches require explicit action.
  Loading and retry are local to the disclosure, not the conversation. Private
  executions use a redacted receipt. The `instance_log_execution_details` view
  checks current row access and current private markers again; a stale public
  header cannot hydrate a subsequently private execution. The classifier handles
  both bare catalog results and results nested under `output`; an uninspectable
  catalog page is not treated as public. Closing the disclosure
  releases detailed data; a different account or permissions revision cannot
  inherit the open state.
- Files uses its own `instance_log_file_receipts` invoker view, not all `tools`
  outputs. It applies the same private-tool classifier before returning even
  a filename or revision. Only successful, identifiable file revisions with a
  local URL for the exact instance, file and version are candidates. The client
  validates the URL independently. No URL
  is fetched by the database. None of the views change the base tables' policies.
- Realtime updates are reduced to the same lightweight representation before
  entering the history cache. The existing Postgres Changes publication is not
  changed: this is not a promise of smaller WebSocket frames for new events.
- A PostgreSQL `57014` can trigger one automatic retry of the first page in a
  visible, online tab, within the original 15-second budget. No write, denied
  read or missing-migration error is retried by that policy.

In a local PostgreSQL 17 test with 1,100 synthetic rows and the same RLS actor,
the same 100-row page serialized to **4,518,099 bytes before, 83,379 after**
(98.15% less uncompressed JSON). Only the 50 tools inside that page ran the
tool projection. Run `REQUIRE_REAL_POSTGRES=1 REPORT_HISTORY_BYTES=1 npm test -- --runInBand __tests__/robots/instance-log-history-postgres.test.ts __tests__/robots/instance-file-receipts-postgres.test.ts`.

`node --test scripts/e2e/robots-lazy-history-browser.test.cjs` exercises the
current history, grouping and disclosure components in offline WebKit and
Chromium. Both engines verified zero detail requests before expansion, the
loading skeleton, the exact eight-plus-one detail IDs, a failed second batch
and isolated retry, and collapse/reopen with a late, obsolete response.

**Makinari database rollout:** `20261215234500_instance_log_history.sql` and
`20261215234501_instance_log_file_receipts.sql` were applied in order on
2026-12-16 at 04:24:50 UTC. Exact-source history, grants and public-key denial
on all three views were verified; the frontend was not deployed. Before its
rollout, test the authenticated Data API with a restricted account, not a
service role. There is deliberately no fallback to a full log read on startup.
The older frontend can still use its original table. After release,
compare first-page payload bytes, p95 latency and SQL timeouts for equivalent
instances; local tests do not measure production improvement.