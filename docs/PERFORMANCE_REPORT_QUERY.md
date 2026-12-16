# Performance report aggregation

## Incident and change

On November 30, 2026, four Makinari Performance reads failed with PostgreSQL
`57014` between 17:51:51 and 17:51:54 UTC. The requests covered November 1–30.
They included three nested lead/conversation/message reads and one conversation
date read. The inspection found no logged lock waits or current blocked sessions.
This is incident evidence, not a measured before/after production benchmark.

The local implementation replaces six direct metric readers with
`lib/dashboard/performance-report.ts`: leads contacted, leads in conversation,
meetings, recorded sales, tasks and metrics overview. They consume the same
`read_performance_report` aggregate instead of downloading customer rows and
counting potentially truncated PostgREST results.

- One aggregate contains current/previous counts and zero-filled UTC daily series.
- The five Outcomes consumers coalesce to one RPC on a cold request even without
  Redis. With Redis, the existing 60-second cache and bounded stale policy apply.
- Cache keys include trusted actor, database environment, site, segment and exact
  timestamps. Client `userId`, route and batch group do not fragment the aggregate.
- Authorization precedes cache access on every request. Batch children use the
  existing server-owned authorization marker, not a header supplied by callers.
- Performance checks global location restrictions before either cache, including
  warm reads. A site-only internal marker cannot bypass that additional check.
- A batch made from stale child data is returned as stale without creating a new
  fresh cache entry or extending the underlying snapshot's freshness.
- The existing guarded service client retains its location authorization check.
  This preserves the historical elevated report read model; it does not introduce
  broader browser access or claim user-scoped RLS equivalence.
- The aggregate RPC retains its ten-second transport deadline. The dashboard batch
  fetch has no ten-second browser timer. The 30-second aggregate lock and 60-second
  batch lock are Redis leases, not request deadlines. The logged timeouts above
  concerned the old queries, not this RPC; measure cold end-to-end latency and
  confirm the deployed route duration before extending the RPC budget. Errors,
  missing RPCs and malformed payloads are not cached as zero activity and do not
  fall back to the costly legacy queries.

## Metric contract

Contacted counts distinct leads with any message. Engagement counts distinct
leads with a `user` message. Daily engagement deduplicates a lead across all of
its conversations each day; summing daily engagement is **not** the period total.
Lead, conversation, task and sale activity use creation timestamps. Meetings use
scheduled timestamps and the existing type-or-consideration-stage predicate.
Recorded sales include all statuses, not revenue. Segments belong to leads and
sales; conversation/task segment filtering goes through a same-site lead.

The previous range ends one millisecond before the current start and has the same
inclusive duration as before. Direct timestamp bounds retain millisecond precision;
higher nonzero precision is rejected rather than silently rounded. The batch
still expands calendar dates to UTC day boundaries. The SQL hard ceiling is 3,660
days in addition to the API's configured limit (93 days by default).

The standalone Conversations KPI remains unchanged because it excludes archived
conversations, unlike the overview activity series. Usage metrics and unrelated
Operations KPIs also retain their own readers.

The six migrated standalone endpoints intentionally use the same bounded report
as the dashboard; a cold individual sales/tasks KPI therefore also computes the
other aggregate metrics. This trades independent per-KPI failure domains for one
consistent snapshot and shared work. An aggregate failure never returns partial
success. Production measurements should include direct consumers, not just batches.

## Rollout boundary

`supabase/migrations/20261130190000_aggregate_performance_report.sql` was applied
to Makinari (`rnjgeloamtszdjplmqxy`) with explicit approval at **2026-11-30
18:16:48 UTC**, using the canonical schema repository's ignored credentials over
session-pooler TLS. The matching web code has **not been deployed** by this task.
The function is
stable, security-invoker, has a fixed search path and is executable only by the
server service role. Application membership/location checks remain mandatory.
No table policies were relaxed. The conversation site/date index is valid and
ready. Independent checks confirmed the exact function body, one exact-source
history entry and denied execution for both browser roles. Canonical/web source
SHA-256: `26c8c0b64ffe4f468b59876eb83dd070ae72f8c60c7e153f4623c0160d0580a6`.

Read-only production SQL checks used the Makinari November 1–30 range and the
service role with an eight-second statement budget. First measured execution:
6,004.701 ms (2,029 shared blocks read). A later warm execution: 33.627 ms (zero
shared blocks read). The result contained 30 daily buckets, seven counts per
period and 3,855 bytes. These are isolated database measurements, not browser/API
latency or a guaranteed cold-cache SLA. No blocked locks remained; the health
advisor completed without warnings. See the canonical repository's
`supabase/validation/20261130_performance_report.md` for application provenance.

After rollout, verify the deployed RPC/grants and refresh schema metadata as needed,
then compare cold/warm November report timings and totals with an authorized
account. Check timeout logs and restricted/foreign-site denial. Local fixtures do
not prove production latency. Reverting the web code is compatible with the
additive RPC/index; do not drop objects while callers still use them.

## Local validation

```bash
npm test -- --runInBand __tests__/api/performance-aggregate.test.ts __tests__/api/performance-schema-regression.test.ts __tests__/api/performance-metric-errors.test.ts __tests__/api/direct-analytics-cache-boundaries.test.ts __tests__/api/dashboard-report-batches.test.ts
npm test -- --runInBand __tests__/dashboard/performance-report-postgres.test.ts
```

Disposable PostgreSQL coverage lives under `__tests__/dashboard` and never uses
a configured remote database URL. It validates aggregation, grant boundaries,
period/segment isolation and counts above the Data API row cap.
The synthetic 1,507-lead/12,056-message execution inspected one messages scan and
returned 588 bytes of aggregate JSON. A local run took approximately 19 ms;
neither that timing nor a fixture query plan predicts production latency.