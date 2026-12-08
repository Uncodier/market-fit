# Recoverable Records Trash

**Status:** The original soft-trash migrations were applied to linked Makinari (`public`) on 2026-11-11
at 03:15:48 UTC and independently verified at 03:16:13 UTC. Live browser success
and application deployment are not claimed. The bulk RPC migration below was tested
only in disposable local PostgreSQL. See [repair history](RECORD_SCHEMA_REPAIR.md) and
[Records E2E contract](../specs/tests/records.md).

## Behavior

- Deleting a record moves it to Trash; its content, fields, relations and diagram
  remain stored until an authorized manager explicitly empties workspace Trash.
- Deleting a collection moves the active category subtree and its active records
  to Trash in one transaction. Confirmation explicitly includes all contained
  records, not only those visible under the current filters.
- The operation assigns one deletion batch and root category. Restoring that root
  restores only categories/records belonging to that batch. An item already in
  Trash before the collection deletion remains there.
- Standalone records can be restored after their parent category is active.
  A child belonging to a collection deletion is restored through the root, not
  through a separate button. The UI displays root collections and standalone records.
- A separately deleted child collection requires its own restore; restoring an
  ancestor does not silently restore previously deleted descendants.
- Existing system collections, including AI Feedback, cannot be trashed as a
  collection. No schema, identity or relation UUID is reinterpreted during restore.
- AI-feedback records with a source identity remain managed through their original
  conversation/robot controls. Empty Trash does not replace or extend that
  backend service-role deletion lifecycle.

## Bulk operations

`restore_all_record_trash(p_site_id uuid)` restores **all** trashed collections
and records in the site, across deletion batches. It works parent-first, then
clears record markers; a missing parent or unreachable deleted category aborts
the whole operation. Single-item restore still honors its original batch rules.

`empty_record_trash(p_site_id uuid)` **permanently deletes** the site's trashed
records and collections, including their saved diagrams, nodes, edges and
embedding jobs. It never removes or reparents a live child to make a deletion
succeed. A foreign dependent, a trashed system collection, or a trashed record
with a source identity (`source_type` or `source_id`) blocks the entire purge.
Stored JSON references elsewhere are not rewritten; external assets, backups
and in-flight external work are outside this transaction.

Both RPCs take only the site ID and return `{site_id, affected_categories,
affected_records}` (counts exclude cascaded storage). An authorized empty set
returns zeroes; an unauthorized call still fails. Each requires `authenticated`,
active unrestricted workspace manager access, and respectively `update` or
`delete` permission. Assignment-limited admins cannot manage the entire site.
There are no new table grants to clients; the migration revokes legacy browser
`TRUNCATE` and `TRIGGER` privileges on the six affected tables. Even a direct DELETE following Empty
in the same transaction is not a purge: only the RPC can create its transient,
transaction- and site-specific private ticket.

Both operations take the existing exclusive Records site fence before inspecting
Trash and recheck manager access after waiting. Use READ COMMITTED; an incompatible
transaction or a conflicting write may abort rather than perform a partial action.
Empty verifies the incoming FK graph before deleting. In particular, the original
category-parent FK can `SET NULL` even though a second composite site FK exists;
the record-category FK cascades. New cascading / nulling dependencies require a
schema review before purge can proceed. Restrictive FKs may still veto a delete.

## Authorization and concurrency

- Record trash uses the existing DELETE RLS through an invoker RPC. A DELETE
  trigger converts permitted deletion into a metadata-only update and suppresses
  physical deletion/cascades. It does not grant delete access to new users.
  The narrowly matched backend AI-feedback exception above is not a general
  service-role purge permission for ordinary records.
- Collection trash, all restoration and Trash listing require a trusted active
  owner/admin, the relevant `user_can` permission and unrestricted site-location
  access. Membership labels or client-supplied site IDs do not grant access.
- Ordinary SELECT adds an active-only restrictive policy for records/categories;
  Trash listing is a minimal authorized RPC, not a bypassing query from the browser.
- Clients cannot write trash metadata. Privileged content/diagram writers cannot
  edit deleted content; restore changes deletion metadata only.
- Site advisory locks serialize trash/restore against category/record creation
  and moves. Identity/site changes are forbidden. Deadlocks may abort a whole
  transaction rather than allowing partial collection changes; no automatic
  replay of uncertain mutations is added.
- Normal editor saves require the exact `updated_at` loaded by the caller. A
  mismatch returns a conflict before writing; a second compare-and-set detects
  concurrent changes during validation. The editor retains unsaved input, displays
  a conflict and offers Reload. Successful saves advance the local version token.

## Relations and background processing

Existing unchanged relation values can remain as historical references even when
their targets become unavailable. New/reassigned values require current readable,
same-site and expected-category targets. Moving between source categories does not
inherit this exemption. Historical reference preservation does not expose target
labels/content or grant permissions; previews independently reauthorize them.

Preview callers split requests to respect server limits and ignore empty legacy
values. Search queries survive changes in other relation selections. A loaded
record in the wrong category is not rendered as a valid constrained graph edge.

Trash cancels queued embedding jobs and guards future admission; the application
checks active readable records before contacting the embedding API. In-flight
external requests cannot be recalled by a database transaction. External workers
must recheck trash status before processing/saving; this repository cannot certify
external worker rollout. Saved diagrams and historical embeddings are retained.

## Migration and operational boundary

Apply only after review and explicit destination approval, in timestamp order:

The following versions are already applied to the linked Makinari project; do not
replay or edit them. Canonical evidence is in `makinari-db-scheme` under
`supabase/validation/20261111_records_trash.md`. Other targets require approval.

1. `20261111032000_records_relation_admission.sql` — relation admission and category
   field contracts, including unchanged historical-reference compatibility.
2. `20261111032100_records_trash_storage.sql` — markers, active SELECT restrictions,
   grants, write/identity guards and administrator authorization helper.
3. `20261111032200_records_trash_rpc.sql` — category/record trash, restore and list.
4. `20261111032300_records_trash_embeddings.sql` — retrieval/background safeguards.

No remote migration is performed by loading the UI or running offline tests.
Deploy application and migrations as a coordinated change; missing functions or
columns fail visibly rather than reverting to destructive DELETE behavior.

The forward-only **local** migration `20261207231000_records_bulk_trash.sql`
requires the creator-access, diagram-guard repair and `20261120232000_records_lock_concurrency.sql`
migrations and the reviewed tenant-aware foreign keys. Verify prerequisites and
obtain destination approval before rollout. There is no automatic expiry.
Tests clean up Records through soft trash and keep exact IDs in their journal;
do not use Empty Trash as general-purpose test cleanup.

## Validation and remaining boundaries

Local PostgreSQL tests exercise subtree atomicity, selective restoration, hidden
record handling, authorization, direct mutation denial, diagram retention and
queue exclusion. UI tests cover confirmation, errors and restoration. Authored
browser cases require the approved QA target and `TEST_RECORDS_TRASH_READY=1`;
this flag is an operator prerequisite, not evidence that the migration works.

Run the bulk database suite locally:

```sh
PATH=/opt/homebrew/bin:$PATH npm test -- --runInBand --runTestsByPath __tests__/records/bulk-trash-postgres.test.ts
```

It initializes a throwaway socket-only PostgreSQL cluster, runs
the SQL migrations against a focused fixture with the real composite/cascading
FKs and Records triggers, and exercises competing transactions in separate
sessions. It does not use configured Supabase URLs or apply remote migrations.

This is not a complete JSON foreign-key implementation: references to deleted or
reclassified targets remain historical, not cascaded relational deletes. Required
clinical/academic cross-record constraints, sensitive-data processing policy and
the 52-pack installer remain separate work. Existing `active`/`published` status
terminology differences across views are unchanged by the Trash lifecycle.