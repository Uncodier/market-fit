# Chat and Tasks membership read performance

## Applied scope

`20261126195000_bound_chat_task_membership.sql` was applied to shared Makinari
at **2026-11-26 19:50:51 UTC** with the narrow Robots read-policy correction.
Only the existing membership policies on tasks, conversations and messages change.
Canonical/web source copies and single exact-source history entries were verified.
Application deployment is not required for this policy-only change.

Actor-independent site/lead/conversation sets replace correlated per-row membership
lookups. All parent reads retain caller RLS, licensing and archival checks. The
original direct user/visitor/agent branches, NULL identity behavior and implicit
write checks are preserved. A visible conversation alone does not grant access to
its messages. Location, internal-review, procurement and anonymous restrictions
are not removed or rewritten. No indexes, privileged reader or permission cache
were introduced.

## Verification

Five new socket-only PostgreSQL tests compare exact visible IDs across access
classes, NULL identities/restriction flags, visible cross-site leads, revocation,
write checks and policy drift. Synthetic scale checks bound parent scans instead
of asserting wall-clock speed. Existing conversation-query and Control Center
data-hook tests also pass: 14 tests across those three suites. The Robots change
has its own 21 passing PostgreSQL tests. Targeted ESLint passed.

Production rehearsals rolled back. Pre-change full conversation reads exceeded
25 seconds, so no successful full before/after live conversation-ID comparison
is claimed. The restricted actor's task and instance ID digests matched across
the change. Independent post-commit reads verified both restricted and owner
lists. Post-commit Chat list with lead/latest-message joins returned in 151.363 ms
in one authenticated SQL measurement. Rehearsals varied from about 91 ms to
several seconds; no unexplained variation is labeled a cache effect or SLA.

The actor-wide message and conversation-lead sets were subsequently replaced by
bounded parent lookups in `20261126201002` at **20:15:30 UTC**; see
[Workspace RLS completion](WORKSPACE_RLS_COMPLETION.md). These SQL checks are not
browser acceptance. Monitor complete request latency and large owner workspaces. All-table
policy optimization is not claimed: Content, Requirements, Segments and Deals were
not changed by these migrations. Their subsequent correction was applied at
20:08:58 UTC; see [Workspace RLS completion](WORKSPACE_RLS_COMPLETION.md).

## Inbox client recovery (November 30, local change)

The browser allows 60 seconds for the whole page, including pagination queries and
enrichment. Within it, an individual transient read gets one retry with jitter, including
pagination and moderation reads. A retired request cannot publish a late
transport failure over a newer first page. After exhaustion, a visible,
interactive list can recover once on focus or reconnection, or be retried
manually. Access denials do not trigger retries.
Optional agent and assignee names have separate 1.5-second budgets; moderation,
conversation visibility and permission denials are never replaced with defaults.

Thread selection reuses the selected conversation's scoped metadata for its agent
ID. Message history also allows 60 seconds; SWR owns its one automatic retry, not the
underlying SDK. Returning to a thread while an aborted history read drains starts one fresh
read after settlement. A history failure offers a read-only retry, not a message
resend. These changes address client-side reliability, not database or pool latency.

## Workspace-wide pending moderation (local change)

Verify `20261123233000_workspace_screen_scope.sql` is installed, then deploy
`20261130191000_bulk_conversation_moderation.sql` before the updated Chat UI
and API. The pending badge counts unarchived conversations visible to the caller,
once per conversation, including those with a pending or accepted unsent proposal.
Search and pagination narrow the list, not the workspace-wide moderation scope.
An unavailable count is not displayed as zero or replaced by the loaded row count.

Accept changes pending proposals to accepted; an accepted proposal awaiting
delivery still belongs in Pending. Reject removes pending and accepted proposals,
preserves manually dispatched interventions and only deletes newly empty threads.
Each bulk action uses one transactional RPC under caller RLS and returns counts,
not the IDs or contents of every affected message. Work in the database still
scales with the affected rows and existing message-summary triggers. Measure
large-workspace execution plans and lock times during rollout.

## Deployment safety for the November 26 policy changes

Both migrations fail closed on audited policy fingerprints, use two-second lock
acquisition limits, and committed with their exact-source history in one transaction
over certificate/hostname-verified TLS. No business DML, role/assignment change,
other pending migration, application deployment or Git publication was performed.
Never replay or edit the applied migration; use a reviewed forward correction.

## Inbox pending count — December 16, 2026

The SQL was applied to shared Makinari and verified on December 17; see the
[database release record](DATABASE_MIGRATIONS.md#records-multiple-link-authoring).
The performance comparisons below are local measurements, not production timings.

Three reads have similar names but different contracts:

| Surface | Read and scope |
| --- | --- |
| Inbox Pending heading and bulk controls | `pending_conversation_count(p_site_id uuid)` after the live first page; all unarchived, caller-visible conversations in this workspace, counted once if stored pending **or** containing a visible eligible proposal. |
| Navigation Chat badge | Exact `HEAD` on `conversations`, scoped to site, `is_archived=false`, `status=pending`. Status only; not the moderation total. |
| Inbox page offset after page one | Filtered, status-only exact count for pagination. Changing pages or searching must not reissue the moderation RPC. |

The remote read-only investigation found the RPC installed. Six completed calls
in `pg_stat_statements` averaged 2.44 s (max 4.91 s), about 20,005 shared block
hits per call. Five SQL timeouts in the 24-hour log sample split between the
count SELECT (three) and its workspace access check (two). Failed and completed
calls are different samples; these are not end-user latency percentiles.

The old count probed `messages` separately for every non-pending, visible parent,
even when almost none had proposals. The access check also fetched Canvas and
assistant feature flags unrelated to Chat. The forward-only
[`20261216120001_chat_pending_count.sql`](../supabase/migrations/20261216120001_chat_pending_count.sql)
checks the old function definitions before replacing two Chat functions:

- `can_access_conversation_moderation` reads the same base workspace projection
  without the two presentation flags. Role and blocked-screen logic is unchanged,
  including for bulk actions. Future workspace authorization changes belong in the
  shared base, not just its presentation wrapper.
- `pending_conversation_count` reads visible site parents once. Stored pending
  parents need no message read. For other visible parents (including NULL status),
  it passes their IDs to the existing partial moderation index, checks the same
  message RLS and `is_bulk_chat_proposal` predicate and counts distinct parents.
  No new table/index, counter cache, trigger, grant, policy or business write.

The browser retains its 12-second aggregate deadline. It no longer immediately
replays a timed-out count. Manual Retry and moderation/Realtime invalidation
remain available: a burst arriving during an in-flight read queues a fresh
snapshot after it rather than starting parallel RPCs. Actor/site changes retire
the old work. Unknown is not zero. There is no automatic replay of moderation
writes, new polling, or change to list and navigation read contracts.

**Local evidence:** Under authenticated PostgreSQL 17 RLS, a synthetic large
workspace (7,008 parents, 2,049 stored pending) went from 4,959 message-index
scans to one scoped `ANY` scan; shared hits fell from about 17,100 to 7,200.
A 402-parent site also needed just one scan rather than 402. These are plan-node
executions, not a claim of one index access or constant-time work. Exact counts
still scale with visible parents, the UUID array and eligible messages. In
particular, large proposal backlogs on one thread require reading matches that
the old `EXISTS` could short-circuit. Check memory, temporary I/O and the actual
plan for representative small, large and high-fanout workspaces before rollout.

```bash
REQUIRE_REAL_POSTGRES=1 npm test -- --runInBand __tests__/chat/pending-count-postgres.test.ts __tests__/chat/pending-count-hook.test.tsx __tests__/components/chat/chat-list-load.test.tsx
```

PostgreSQL tests use a socket-only disposable cluster; the hook/UI tests do not
call Supabase. For an approved rollout compare authenticated totals and inner
`EXPLAIN (ANALYZE, BUFFERS)` plans with the same actor, workspace and snapshot;
time admission separately. An outer `EXPLAIN` on the PL/pgSQL RPC hides the
inner scans. Verify the installed partial index, function definitions and grants;
do not bypass a failed prerequisite check. Monitor count calls, SQLSTATE `57014`,
buffers and unavailable headings after rollout. No live speedup is claimed.