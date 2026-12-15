# Robots reads and assistant recovery

## Why these paths are separate

On December 15, 2026, 642 image-path GETs for 426 distinct instances reached
the gateway between 22:25 and 22:34:42 UTC. The header loaded latest images for
the whole site, not just the tabs on screen. Independently, the minute cron
searched logs for stalled turns. Two recovery query fingerprints accounted for
12 SQL statement timeouts in the 21:34:42–22:34:42 UTC sample. These are
workload observations, not a host restart diagnosis.

## Web contract

- The responsive header requests the selected/visible tabs and up to three
  overflow avatars after measuring its width. It does not read archived tabs,
  messages, file histories or exact asset/requirement counts. Imprenta and
  Workflow also request the node/workflow counts needed for highlighting.
- The browser modal calculates tab counts across the non-archived list, not
  just the first page. Avatar and message previews follow the displayed page;
  archived rows request their own counts when shown. The table does not need
  recent file lists. The base list's SWR key includes both actor and site and
  never carries names over to a new account while its permissions load.
- Mobile keeps the full list searchable but requests avatar paths only for the
  displayed page. Opening an individual instance does not preload its site's
  other avatars.
- The header, browser and mobile list share one avatar resolver. Relative keys
  use the active `assets` bucket. On the gateway, persisted public Storage URLs
  from the configured legacy project use the new origin for display only;
  signed and third-party URLs keep their original origin. Instance creation
  does not query or resolve avatars.
- `get_robot_dashboard_summaries` takes at most 50 IDs; each enabled section
  has its own SQL statement. Omitted sections are null, not empty results.
  Node/workflow and asset/requirement counts, when requested, are exact;
  latest messages distinguish user actions from agent/system activity.
- The function runs with the caller's privileges and an empty search path.
  Parent RLS determines visible instances. Every child read also checks its
  site and its own RLS. Unknown or invisible instances are omitted. Anonymous
  callers cannot execute this RPC. No permission policy or claim RPC changes.
- The client sends sequential batches, cancels discarded reads and scopes
  results to the account, site, confirmed permission revision and requested
  fields. It consumes the existing Robots permission check rather than polling
  membership per component. Visible, online consumers refresh expired reads
  after 60 seconds; same-scope results are retained during refresh, not across
  permission changes. Errors do not trigger
  individual table lookups. Demo rendering uses the selected local fixture;
  it is not a production fallback.

## Local evidence

- The header test renders 426 unarchived instances. Before measurement it
  sends zero dashboard requests; after measuring six visible tabs it sends
  **one** request for nine IDs, including the three visible overflow avatars.
  No message or exact asset/requirement count is requested by the header.
- The PostgreSQL 17 regression fixture executes both recovery query shapes
  with bound JSON keys and values. On 600,033 synthetic logs, the deployed
  stranded/Gear shapes retained identical results. In the sampled custom
  plans the number of shared block accesses fell from 1,993/1,996 to 10/9;
  for generic plans from 4,719/4,722 to 1,994/1,997. These are buffer
  accesses, not disk IOPS. Generic plans still recheck the trusted slice.
- The two new B-trees occupied about 4.1 MiB and 16 KiB on that fixture.
  There is a write/storage cost: one index entry per log in the generic index;
  only running trusted user actions appear in the custom-plan index. The
  stability of these measurements depends on the production data distribution.

Run the offline release contract (UI, legacy RPC compatibility, actual
sharing-grant changes and recovery plans) with a local PostgreSQL 17
installation. No database URL is used:

```sh
REQUIRE_REAL_POSTGRES=1 npm test -- --runInBand --config jest.instance-assets.config.cjs
```

## Rollout and verification

These changes are integrated on the `473fd6091` main release line. They do
not replace the actor/permission-bound base list, member controls, or mobile
navigation. The standalone recovery indexes do not require a web or API
deployment. The old asset summary RPC remains available for existing bundles.

1. Review the forward dashboard migration ending in
   `20261215225900_robot_dashboard_summaries.sql`. Apply it **before** the web
   change, only after approval for the target. Confirm PostgREST schema reload,
   invoker mode, actual grants, and success/denial under user-scoped RLS. A web
   rollback can use the prior queries without removing the new function.
2. The assistant recovery indexes are independent of the web release. The
   `20261215230000` migration indexes the two bound columns (trusted action and
   log type) so a generic prepared plan need not infer a JSON predicate. The
   `20261215230001` migration indexes only running trusted user actions for
   custom plans. Neither index omits an old action based on its age.
   Follow each migration's **standalone concurrent-build** instructions, including lock and
   statement timeouts, free disk/WAL, and verification that the index is valid
   and ready. Never replace a failed concurrent build with blocking DDL on the
   live log table. Keep recovery cadence, query predicates, ordering, limits,
   leases and final claim checks intact.
3. In staging, compare identical reads with the same authorized account: latest
   avatar, archived/search tabs, exact counts, selected tab after resize, both
   authors' message previews, and session/site changes during a request. No
   job or billing mutation is needed to validate query planning.
4. After a separately approved rollout compare gateway avatar GET volume,
   dashboard RPC p95/error rate, recovery fingerprint timings and timeouts,
   and host CPU/I/O at comparable traffic. Old bundles can continue to issue
   the previous GETs. A synthetic planner improvement is not an end-to-end
   production latency guarantee.