# Document-only preview baseline

This describes the document-only schema and rollout plan from `a38d67039`,
before category sharing. For the current UI, migration order and category
inheritance rules, use [the combined sharing guide](RECORD_MEMBER_ACCESS.md).
This baseline is historical. After `20261222040000_records_sharing_all_workspaces.sql`,
the opt-in and operator enable/disable instructions below no longer apply.

An owner or admin who can
already read and edit a native document can open **Share record** in its toolbar.
A recipient selects the same workspace, then **Records → Shared with me**. This
is a separate, signed-in preview, not the normal editor, a public link or a role
change. No invitation is sent. A team-member property is not a direct grant.
New grants are disabled while the editor has unsaved document/canvas edits, a
save in progress or an unresolved save failure. Save or reload before sharing;
the panel still permits revocation. The database cannot observe unsaved edits
in a browser; this editor safeguard is not a substitute for DB authorization.

## What is and is not disclosed

- The one preview RPC returns only `record_id`, `title` (up to 200 characters)
  and `body` (the first 4,000 characters of the description). The latter two
  can be null. A conservative character allowlist is applied to each **entire**
  field before truncation; markup, URLs with paths and domain-like text are
  omitted rather than rendered or fetched. Some innocuous punctuation, dates,
  filenames, decimal numbers or non-ASCII text can therefore be omitted too.
  Do not put sensitive information into text you intend to share.
- No record JSON, custom or hidden fields, relation values, category, graph,
  canvas nodes/attachments, asset identifiers/paths, generated images, summary,
  embeddings or job metadata is part of this grant. The screen consumes no
  legacy read, writer, preview resolver, file fetch, export or summary API.
- Sharing does **not** change object ACLs, sign an attachment URL, or grant
  Storage access. In particular `uploadAssetFile` can return a **public** URL.
  Withdrawing a document grant cannot invalidate that URL, an independent
  asset-library permission, an unexpired bearer URL, a download or a copy.
  Migrating existing objects to private storage and providing separately
  authorized downloads would be a different release. Do not attach sensitive
  files to a public bucket on the assumption that document revocation protects them.
- After revoke commits, a fresh share read omits that record. Already-authorized
  in-flight responses, content already seen or copied, independent assignment,
  authorship or workspace-wide access cannot be retracted. The foreground UI
  rechecks at 30-second intervals and on focus, clears on background/pagehide or
  offline, clears before a refresh, and ignores replies for old scopes. This is
  not instantaneous erasure and a suspended browser can delay timers. There is
  no durable preview cache or fallback when a refresh fails.

## DB boundary

`list_record_access_members` derives the record's workspace; its access flags
distinguish **direct** from **inherited row rules**, not proof of the target's
effective access. A manager must have a non-anonymous signed-in identity, an
active workspace, effective owner/admin role, select and update capabilities,
unrestricted location scope and intrinsic access to the active native record
under Records RLS. Non-primary managers also need an eligible membership.
The primary owner can operate without a membership row.

`set_record_member_access` locks the record, site and relevant ownership/member
rows, rechecks the manager, and checks the roster's member ID **and current
binding** for grant *and* revoke. The binding is a stale-selection check, never
an authorization credential. Replacement, removal, rebind (even A → B → A),
deactivation or manual disable retires the previous selection and grants.
The setter also requires the roster's `acl_revision` for **this record and
membership**. Zero means never decided. Every successful decision consumes the
revision, including a revoke that leaves the record unshared. Revoke keeps a
private, non-readable tombstone until membership incarnation or record removal.
A delayed action is rejected even if the current boolean looks the same again.
On conflict reload the roster and decide again; never retry automatically.
There is no old-signature overload or default for the expected revision.

Grant admission, roster and reads share a target predicate. It requires
`site_user_has_effective_access(site_id,user_id) IS TRUE`, the exact eligible
seat, an unambiguous active membership and **no** retained location exclusion
on any membership linked to the account. The actor-only location helpers are
not invoked on the manager as a proxy for the target. This conservative rule
can exclude a target who is normally location-exempt (for example an admin),
including exclusions retained in another, inactive workspace membership. A
new grant while excluded is refused, not stored for activation later. The
actual session and its global/site location helpers are still checked on read.
A manager may revoke an existing direct grant even while the recipient is
temporarily ineligible. Previously valid, unrevoked grants can resume after a
temporary license, location or screen block is removed. A grant cannot relax
workspace, effective-role, location, source-managed or Trash restrictions. A
stored grant is dormant while trashed; restoring the same document can restore
its preview unless the grant has been revoked. Permanently deleting it cascades.

`read_my_shared_records(p_site_id, p_after)` uses the session identity, current
same-workspace member tuple, DB enablement, current seat, role, flags, screen
and location checks on **each** read. Restricted-location users are excluded,
even if they could normally see some Records. The fixed projection executes
as a dedicated NOLOGIN, NOBYPASSRLS role inheriting `authenticated` policies.
Only its exact `CURRENT_USER` can use the grant branch of the two reviewed
SELECT policies. No API role is a member of this role. All other restrictive
policies still apply. TRUE hints, request headers, record visibility and browser
flags cannot switch roles. The manager scope probe has a *different* database
identity. The preview role owns no public entry point or table.

For ordinary requests the original ownership expressions are unchanged. The
normal Records list, detail, diagram and `can_access_record_diagram` SELECTs do
not expand; the diagram, category-property, embed and deferred indexing writers
do not acquire a newly visible row. INSERT/UPDATE/DELETE policies, column ACLs,
object storage and service-role behavior are not widened. Service credentials
bypass RLS independently; no client-side check protects their callers.

## Rollout contract (future, separately authorized)

1. See [the rollout ledger](RECORDS_POS_SCHEMA_ROLLOUT_20261218.md). The edit
   hint and diagram bridge were installed, **not** new application writers or
   sharing. Install **only** `20261218220000_record_member_previews.sql` after
   confirming target, history, reviewed definitions, role memberships/ACLs and
   Data API exposure. The former untracked `20261217040000_record_member_access.sql`
   draft is superseded: **do not apply or include it**, replay historical SQL,
   alter applied migrations, or run a blanket migration push. Stop if an old
   share installation is present. The candidate aborts on an unexpected writer
   ACL, ownership policy shape or optional bulk-purge installation. Do not
   install blocked Trash migrations as prerequisites. No historical backfill.
   Verify the only setter identity is
   `public.set_record_member_access(uuid,uuid,uuid,integer,boolean)`
   (`p_record_id`, `p_member_id`, `p_binding`, `p_expected_revision`, `p_granted`);
   update any catalog checks/wrappers accordingly. Do not expose an adapter
   that rereads a fresh revision on behalf of a stale request.
2. Installing this migration leaves the private enabled-site table **empty**.
   There is no browser, service API, env-var or request-controlled enable switch.
   Version, deploy and independently verify web and API perimeter changes before
   any opt-in. Review all privileged record/summary/asset/index paths, caches,
   direct Storage access and still-reachable old server versions. A service-only
   caller with an independent authorization flaw is **not** repaired by the
   preview RPC. If there is any doubt, keep the site disabled.
3. In a separately approved disposable environment verify two actors/two tenants:
   reject anonymous, non-manager and stale roster calls; grant exactly one of two
   records and check only the new RPC sees it; normal detail/diagram/legacy writer
   admission and private assets remain unavailable; revoke and issue a new read;
   verify the independent assignment case. Validate computed-field discovery,
   private schema exclusion, role ACLs, browser refresh/focus and API behavior in
   that environment. Unit/PG fixtures are not evidence of an authenticated live run.
4. A DB operator, **only after explicit site-specific approval**, may bind a
   verified active workspace UUID to the *single* parameter below. Execute **one**
   statement as appropriate in a reviewed transaction, check exactly one matching
   `RETURNING` row, otherwise roll back. These are templates, not application RPCs.

   ```sql
   -- Enable one previously disabled workspace; duplicate = error, not success.
   INSERT INTO record_access_private.enabled_sites(site_id)
     SELECT id FROM public.sites WHERE id = $1::uuid AND archived_at IS NULL
     RETURNING site_id;
   -- Or disable one enabled workspace before rollback or responder review.
   DELETE FROM record_access_private.enabled_sites WHERE site_id = $1::uuid
     RETURNING site_id;
   ```

   Disabling suppresses existing direct previews and stops new grants, but
   preserves authorized revocation. Re-enabling can reactivate unrevoked grants.
   Do not replace this opt-in with a broad SELECT exception or roll back to the
   superseded draft. No operator action is part of the local candidate.

## Offline verification

```sh
REQUIRE_REAL_POSTGRES=1 npm test -- --runInBand --runTestsByPath \
  __tests__/records/record-member-access-postgres.test.ts \
  __tests__/records/record-member-access-ui.test.tsx \
  __tests__/records/record-member-client.test.ts \
  __tests__/records/shared-record-previews.test.tsx \
  __tests__/records/record-item-client.test.tsx \
  __tests__/records/record-actions-security.test.ts \
  __tests__/records/page-category-creation.test.tsx \
  __tests__/records/page-header.test.tsx
```

The PG suite uses a temporary socket-only cluster, checks `listen_addresses`,
installs a synthetic baseline and executes **only the new candidate SQL**. It
does not bootstrap a live Supabase tenant, exercise Storage or deploy the API.