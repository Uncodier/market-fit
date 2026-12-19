# Per-site license limits

## Scope and admission

Licenses belong to `billing.site_id`. Toolbox (`commission`) includes one member,
Engine five, Foundry ten, and Enterprise/Reactor supports teams above ten without
a configured upper seat cap. This is not a quota on the number of projects owned
by a user. No site-count limit is introduced.

Credits Monthly (`credits`) is a separate, email-bound $10/month license. Each
verified paid month replaces its 50-credit base allowance; unused included
credits do not roll over. It includes five seats (including the owner), three
social accounts and web, with **zero** included custom agent connections. While
paid it uses the Engine sale fee (6%) and attendance allowance (10). Like other
plans, the resource limits can use verified paid connection add-ons, not extra
seats. Direct licenses have **no add-on checkout at launch**. The ordinary site
subscription checkout must not be used to buy either the base or extras for a
directly licensed site. See [Direct license purchases](STRIPE_DIRECT_LICENSES.md).

**Agent delivery on Credits Monthly:** Web chat does not require a connection.
For external sends, select a specific licensed connection or reply through a
verified inbound binding. An existing SMTP or AgentMail inbox, a Twilio number,
environment credentials, or the presence of a single connected sender does not
authorize a default. A failed delivery cannot select a different sender. An
expired monthly license still attached to the site does not restore legacy
channels. This restriction is on workspace agent channels, not platform Auth
or billing notices, Gear access, or licensed social publishing.

Install `20261220012000_credits_licensed_channel_defaults.sql` before deploying
the matching API and workers. Its service-only `get_site_licensed_resources`
projection supplies `legacy_channels_allowed` from the stored billing plan and
omits restricted legacy settings without erasing them. Consumers must not
treat an old/missing policy, a read failure, or a raw settings read as permission
to provision or use a default channel. Direct add-on checkout is not enabled.

The primary owner reserves one seat, even when their `site_members` row is absent.
Active members and pending invitations reserve seats. Rejected memberships do not.
Connection add-ons never purchase member seats. Suspended memberships retain their
original active/pending status but do not authorize workspace access.

The team selector loads the authenticated site's member-license summary. At the
limit, selecting a new invitation opens the upgrade dialog before creating a
draft. A last-seat race returns a structured `MEMBER_LIMIT` response that opens
the same dialog instead of an invitation failure toast. Drafts are retained when
a partially saved batch needs an upgrade.

Accepting an unsuspended pending invitation does not consume a second seat. A
suspended invitation shows a license dialog without an error toast. Only a trusted
existing owner/manager can navigate to upgrade that site's billing. Other invitees
are instructed to ask the owner, then explicitly retry; acceptance does not run in
an automatic retry loop. Emails require a previously reserved membership.

## Effective changes and reversible suspension

`20261007220000_site_license_enforcement.sql` enforces admission under a parent-site
lock and reconciles effective billing changes. PostgreSQL, not browser counters,
owns the invariant. Direct Data API and service writes pass through the same
triggers. Repeatable-read license writes fail closed with a serialization error;
callers must retry the complete transaction using supported isolation.

When allowances shrink, the primary owner stays enabled, followed by the earliest
members by trusted `created_at`, with ID as a deterministic tie-breaker. Remaining
members are marked `license_suspended`, not removed. An upgrade or a freed seat
restores eligible license-suspended members in that order. Role, invitation status,
assignment history and business records remain intact.

The workspace selector uses the signed-in user's `get_my_accessible_sites`
RPC for authoritative reads, so it honors effective coverage even before
the persisted suspension flag catches up. The selected workspace also checks
its effective role at entry, on visibility/reconnection, and every minute
while visible. A confirmed loss retires the selection and its pending reads,
clears its saved selection, and returns the member to Projects with an access
notice. Other projects and the signed-in session remain available. Transport,
Auth and timeout errors are not evidence of revoked access. To restore access,
the owner resolves the license or membership and the member retries the picker.

The desktop sidebar uses the credits widget slot for a **Manage billing** link
when the selected workspace confirms the signed-in user's owner role. The link
opens the existing Billing screen and does not depend on the credit balance.
Other eligible roles keep the existing credits widget behavior.

### Manual member activation

Team settings uses an **Active / Inactive** switch for persisted non-owner members.
The primary owner remains enabled with an **Owner** badge and no activation switch. Only team managers
can change activation; server authorization and the database also protect owners.
Changes save immediately, independently of unsaved name, role or invitation edits.
Switches are vertically centered in the member header. Inactive members collapse
to their header and move below enabled members and invitation drafts. The switch
remains visible to reactivate them; reactivation expands the card and restores its
enabled-group position. This is presentation-only ordering: form indices, unsaved
edits, membership identity and database license priority remain unchanged.
Pending invitations retain their Pending badge and can release their reserved seat
without being accepted or deleted. Draft and rejected invitations cannot be toggled.

`20261007223500_manual_member_deactivation.sql` adds `manually_disabled` and a
service-only `set_site_member_enabled` RPC. Manual deactivation sets
`license_suspended` too, preserving the original status, role, membership ID and
all historical records. It removes the member from seat usage and automatic
restoration. Upgrading or freeing another seat does **not** reactivate manually
disabled members; a manager must turn the switch back on. Freed capacity may
restore another automatically license-suspended member under the existing policy.

Reactivation checks capacity atomically under the same site lock as invitations
and billing changes. A full plan returns the existing upgrade dialog and leaves
the switch off. The client refreshes seat usage and suspension flags without
discarding unsaved team edits. A failed write retains the previous switch state.

The authenticated `POST /api/site-members/[siteId]/enabled` boundary validates
the request and manager permissions before calling the service-only RPC. Browser
writes cannot set either suspension flag directly. The new migration must follow
both existing license migrations and requires explicit target approval; this
feature change does not apply migrations or resolve the prior license rollout
review blockers (settings upserts, suspended-channel validation, legacy membership
RPC authorization, and invitation delivery/resume behavior).

Connected social accounts retain limits 1/3/6/10; custom agent connections retain
0/1/3/10. The web channel is not a paid custom connection. Social and custom-channel
excesses share one `addons_count` pool. Resource JSON receives protected
`_license.order` metadata; future additions keep server-assigned order even when
the client prepends or reorders cards. The initial backfill uses existing social
array order, then agent array order because historic cross-category chronology
was not persisted. ID-less legacy records use a state-independent fingerprint;
changing their identifying fields makes them a new, later resource.

Existing duplicate identities are retained, not merged or deleted. Each stored
occurrence receives a distinct server-managed order and consumes capacity when
active. Writes cannot introduce duplicates or increase an existing identity's
occurrence count. Duplicate edits, reorders or removals must retain the returned
`_license` metadata to match the correct stored occurrence. Unchanged arrays may
omit this metadata; ambiguous changes fail closed rather than transferring another
record's suspension or restoration state.

Excess socials become inactive and excess custom channels receive the
`license_suspended` status. Original activation state is retained in `_license`
only for resources suspended by licensing. Increasing allowances restores those
resources, not manually disconnected resources. Removing a suspended connection
also removes its restoration intent. A social record already inactive because of
licensing needs an authorized server action/removal to distinguish an intentional
manual disconnect from an ordinary settings save.

The app's publication and routing selectors exclude suspension markers even if
provider metadata reports a connection as active. Settings writes publish the row
returned after database enforcement, not the optimistic submitted JSON. The app
does not delete provider accounts as part of a downgrade. Independently running
provider/Temporal jobs must honor the same persisted flags; stopping work already
dispatched by external services is not implemented by this repository.

### Onboarding progress writes

The onboarding checklist updates only `settings.onboarding`, scoped by `site_id`
under the user's session and existing RLS. It does not upsert the full settings
row: PostgreSQL runs INSERT triggers before resolving an upsert conflict, so
replaying stored `_license` metadata can reject even an owner's progress save.
Missing settings are initialized with only `site_id` and `onboarding`; an insert
conflict reloads the existing progress before updating it. Failed writes do not
mark tasks complete, and automatic validation writes only newly completed tasks.
This application fix does not weaken license protection or require a migration;
other full-settings upsert callers remain outside its scope.

Regression coverage includes the React hook and the existing license triggers in
an isolated, socket-only PostgreSQL cluster:

```bash
npm test -- --runInBand __tests__/dashboard
```

## Upgrade and billing safety

The billing selector displays seat allowances and highlights the minimum plan for
the site's member and connection demand, including suspended resources. If even
Enterprise exceeds connection allowances, extra connection add-ons are still
required; it does not mean unlimited connections. A URL's `requiredPlan` is only a
display preference, not authority to change billing.

Upgrade deep links select only an accessible site before rendering its billing.
The previous site's checkout is never rendered while selection is pending.
Paid changes keep the existing Stripe confirmation/portal and annual-price
contracts. No provider account is disconnected before Stripe confirms a change;
suspension is an effective database entitlement transition, not a button-click
side effect. Scheduled cancellation retains current allowances until terminal
subscription status.

## Rollout and validation

### Project creation and row visibility

`20261019190000_fix_site_creation_returning_rls.sql` corrects the restrictive
`license_sites_access` policy's `USING` expression. PostgREST's site insert with
`.select()` uses `INSERT ... RETURNING`, which checks SELECT visibility before
AFTER INSERT triggers. The STABLE `current_user_site_role()` lookup cannot see
the newly inserted site in the statement snapshot, so the old policy rejects
even a signed-in user's first project with SQLSTATE `42501` and rolls back the
insert. Retrying without a logo does not resolve this authorization failure.

The correction checks the primary owner directly from the candidate row's
`user_id = auth.uid()`, retaining the suspension-aware role lookup for other
members. It does not change `WITH CHECK`, permissive ownership policies,
`sites_active_only`, archival guards, billing triggers or grants. Foreign-owner
inserts and cross-site reads/writes remain denied; suspended members cannot
access their former workspace but can create projects of their own. No service
role or browser workaround is needed.

This is a forward-only, transactional, rerunnable policy change, with no backfill
or customer-data mutation. Apply it only after explicit target approval; adding
the file does not fix an already deployed database. The disposable PostgreSQL
suite reproduces the original failure and rollback, then verifies creation with
returned rows, subsequent settings access, missing identity, cross-tenant denial,
member suspension/manual deactivation and archival protections:

```sh
npm test -- --runInBand __tests__/security/site-creation-rls-migration.test.ts
```

### Original license-enforcement rollout

Apply the forward migration only after explicit approval of the database target,
reviewing existing triggers, policies and shared API credit/annual prerequisites.
It includes a non-destructive backfill that immediately suspends existing excesses;
review the impact before application. Deploy the migration before the application
uses the new column and service-only `get_site_member_license` RPC. Missing or
malformed licensing data produces availability failure, never a guessed valid
entitlement. No migration is applied merely by adding this file.

### Failed draft installation: duplicate resource identity

The original draft rejected legacy duplicate resource identities even during a
member-only settings synchronization. The corrected draft handles those stored
occurrences as described above; it does not bypass triggers or remove accounts.
Its disposable PostgreSQL regression reproduces the full member-reconciliation
failure before verifying the fix.

If execution failed inside the complete `BEGIN`/`COMMIT` transaction, the schema
and backfill changes from that execution roll back. If the SQL connection remains
in an aborted transaction, run `ROLLBACK;` before retrying. After confirming that
`20261007220000` has never committed in the target environment, execute the entire
corrected file, not just its final backfill block or a previously copied version.
Do not mark a failed migration as applied. If this timestamp was already applied
successfully elsewhere, preserve that environment's migration history and use a
separate forward correction; editing the local draft does not update installed
functions. Remote application requires explicit target approval.

Apply `20261007220001_atomic_partner_license.sql` after the license-enforcement
migration. The partner route uses its service-only RPC to claim the license and
apply entitlements atomically. Inactive, refunded, unowned or already-linked
licenses cannot grant a plan. Existing Stripe subscription bindings require a
separate billing-support reconciliation instead of silently replacing paid service.
Provider billing errors roll back the license claim too; repeat applications do
not directly read or overwrite credit balances.

The migration also restricts the legacy unrestricted partner-license management
policy to `service_role` and makes role/list/RLS boundaries suspension-aware. It
preserves the existing financial billing guards. Suspended users retain historical
records but cannot use old active membership or ownership policies to bypass the
new access check.

Run focused regression suites with npm/Jest. The database suites start disposable,
socket-only PostgreSQL clusters and never use an environment database URL:

```sh
npm test -- --runInBand __tests__/security/site-member-license-migration.test.ts __tests__/security/site-resource-license-migration.test.ts
npm test -- --runInBand __tests__/components/settings/member-license.test.tsx __tests__/components/billing/team-invitation-license.test.tsx __tests__/components/billing/member-license-ui.test.tsx __tests__/lib/license-entitlements.test.ts
npm test -- --runInBand __tests__/components/settings/member-activation.test.tsx __tests__/components/settings/team-section-license.test.tsx
npm test -- --runInBand __tests__/api/site-member-enabled.test.ts __tests__/api/site-member-owner-display.test.ts __tests__/services/site-member-enabled-service.test.ts __tests__/security/manual-member-deactivation-migration.test.ts
```

`LICENSE_TEST_PG_BIN` selects local PostgreSQL binaries; the default is the
Homebrew PostgreSQL 17 location. Review skipped database tests if binaries are
unavailable. UI and mocked API tests alone do not establish concurrency safety.