# Order status and concurrent screens

## Source-proven failure paths

Orders previously finished its optimistic SWR mutation before the status Server
Action settled. A realtime/focus read could publish an older status during the
write. Its server list also used a five-second Redis entry (with a longer stale
fallback), including when another writer had changed the database before cache
invalidation ran. A realtime event did not guarantee a fresh read.

Existing-order checkout also wrote `status` in branches intended to preserve
kitchen progress. An unpaid Send/Draft or a non-atomic self-service payment could
read `pending`, then overwrite a concurrent `in_progress` or `completed` change.
The checkout admission identity prevents duplicate execution of the same attempt;
it does not serialize every writer of the order's lifecycle.

These are deterministic code-level mechanisms, not attribution of a specific
production incident. No production order, logs, or deployed triggers were read.
Opening an idle kiosk does not itself prove a writer exists. A POS tab may dispatch
previously accepted outbox work in the background. Printer acknowledgements write
print history, not the parent order's status, in the checked-in implementation.

## Bounded repair

- The live Orders list requests `listOrders(params, { fresh: true })` for all SWR
  loads. Authentication, membership and location verification still precede the
  user-scoped RLS query. Other list consumers retain their existing cache path.
- Dropping a card in another column previews its status immediately, even while
  an earlier write is queued. Writes stay serialized and bound to the clicked
  list key. The latest pending move wins for each order. A failed save removes
  only that move and surfaces the error; it does not reset the board.
- A successful write merges the returned row into the list. Until a fresh read
  confirms its status or returns a newer `updated_at`, a lagging read cannot
  undo the move. Only status is protected: other fields still refresh and a
  row absent from a filtered or permission-scoped read is never restored.
- Non-atomic checkout omits `status` when the calculated status equals the observed
  value. The returned row supplies the actual status for finalization.
- An intentional non-atomic status transition filters by the observed status as
  well as the site and order. A concurrent different status fails rather than
  being overwritten or retried automatically. The paid POS atomic RPC is unchanged.

Existing Orders debounce, hidden/offline deferral and one-dirty-follow-up behavior
remain intact. Freshness bypasses result caching; it does not add polling or claim
distributed request coalescing across devices.

## Unchanged rules and residual boundaries

**Send still sets an ordinary existing order to `pending` when a product is added
or its quantity increases.** This is an explicit reopening policy, not an idle-tab
sync effect. Changing it requires a separate work/fulfillment decision.

This repair is not a transaction protocol for all order/sale/line writers. The
non-atomic branch still writes the sale before the order; an order conflict may
occur after that sale write. Reconcile ambiguous checkout outcomes instead of
blindly retrying. Concurrent line status/metadata writes, lifecycle ABA changes,
provider reconciliation and installed legacy triggers require separate review.
No database migration is introduced or applied.

## Offline validation and rollout

### Local concurrency and connection diagnostics

`npm test -- --runInBand --runTestsByPath __tests__/pos/checkout-concurrency-postgres.test.ts`
exercises the non-atomic existing-order Send writer using a disposable PostgreSQL
cluster and separate commits. With PostgreSQL binaries available, the test
characterizes a partial write after cancellation; passing is evidence of the
remaining defect, not an atomicity guarantee. It does not contact a payment provider.

For a local development baseline, use a disposable workspace. In each tab's
DevTools run `sessionStorage.setItem('mf:realtime-diagnostics', '1')`, reload,
and call `window.mfRealtimeSnapshot()` after the workspace loads. Record one
snapshot per tab before and after the same settings change. Sum `connectedSockets`
across tabs for the instantaneous connected count of the shared Supabase browser
clients. `channels` counts registered channels, not independent sockets. Compare
`socketAttempts` and `socketOpens` deltas after disconnect/reconnect; attempts
include first connections and intentional reopenings, not just outage retries.
Compare `siteResources.readsStarted` with `local`, `broadcast`, and `realtime`
signal deltas. These are read starts in the site-resource mirror only, not total
database queries or unique database changes. Counters reset on reload. Remove
the session key and reload to disable. No identifiers, payloads, remote telemetry,
background polling, production quota or cross-device totals are collected.

```bash
npm test -- --runInBand __tests__/orders/use-orders-data.test.tsx __tests__/orders/location-cache-boundary.test.ts __tests__/orders/date-filter-page.test.tsx __tests__/pos/checkout-status-preservation.test.ts __tests__/pos/checkout-atomic-records.test.ts __tests__/commerce/self-service-lifecycle.test.ts
```

The fixtures copy read snapshots and interleave a second screen's status change
before persistence. SWR tests interleave realtime reads before, during and after
a delayed write and verify immediate queued moves, rollback and site isolation.
These are offline regressions, not live multi-device/database evidence.
Deployment is a separate approved action;
reload Orders, POS and kiosk tabs afterward to retire older clients. Do not clear
browser storage or discard pending outbox payments as a workaround.