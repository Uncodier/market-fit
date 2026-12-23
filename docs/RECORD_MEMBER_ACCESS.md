# Share Records and categories with a team member

In **Records**, open a category and select **Share category** next to **Add
comment**, above its title. Choose the workspace member and grant view access.
For a single document instead, open it and choose **Share record** in its
toolbar. The pickers load on demand. They do not invite new users, create
public links, or send notifications.

## What a category share includes

- The recipient can read text previews of the category and its saved notes,
  eligible subcategories at any depth, and documents in those categories.
  It is a grant on the selected category, not a series of grants on its current
  records. Empty categories can be shared before they have any documents.
- Membership in the tree is evaluated on read. A newly added child inherits
  the share; a document or subtree moved out no longer inherits it. Sharing a
  child does not share its parents or siblings. Trashed and system-managed
  categories do not pass the share through to their descendants.
- Moving an existing branch under a shared category can expose its contents.
  When a move could expand access, it requires a manager who can share both
  the branch and its destination. This also applies to direct parent updates.
- Use the same picker to remove a direct grant. An independent grant on a
  document, a different category grant or a member's ordinary workspace access
  is not revoked by that decision. Inherited category access is removed at
  the ancestor that granted it, not at the child.
- Owners and admins need unrestricted Records management scope to grant a
  subtree. Being allowed to edit a category's notes is not enough. The server
  derives the workspace from the category, verifies the current manager and
  membership, and checks the member binding and decision revision. Reload the
  roster after a conflict; do not automatically repeat the mutation.
- Save or reload pending notes before granting access from that category.
  You can still revoke a direct share while edits are pending.

## What the recipient sees

Select the same workspace and open **Records → Collections → Shared with me**,
under **All Records** (on mobile, open the Collections panel). **Documents**
lists individual and inherited document previews; **Categories** lists the
shared category pages and their notes. Both are signed-in, read-only lists.
No preview opens the normal editor. A direct document grant does not share its
category. No access to attachments, links, comments, custom fields, canvas,
exports, or the underlying storage objects is conferred by a preview grant.

The preview APIs return only a resource ID and bounded plain-text title/body.
Unsafe or unsupported rich content may be omitted entirely. Text already
delivered, copied, downloaded or independently available cannot be retracted.
The open preview rechecks on focus and periodically, clears before refreshing,
and drops its data on background, scope change, offline or read failure. There
is no fallback to full documents or to a cached preview.

## Rollout boundary

Local implementation and disposable tests are not a deployment. Before an
approved rollout, verify the actual target, RLS policies, grants, function
owners, Data API exposure and [schema prerequisites](RECORDS_POS_SCHEMA_ROLLOUT_20261218.md).
The preview schema uses `20261218220000_record_member_previews.sql` followed by
`20261218230000_record_category_previews.sql`. Do not install the superseded
`20261217040000_record_member_access.sql` draft or run a blanket migration push.
Check versions before applying anything: do not replay an installed migration.
The [document-preview baseline](RECORD_MEMBER_PREVIEW_BASELINE.md) explains the
membership binding, decision revision, revocation limits and operator checks
that the category extension builds on.

After both preview migrations, `20261222040000_records_sharing_all_workspaces.sql`
removes the per-workspace opt-in for existing and future active workspaces.
Sharing is available by default, but no member receives a preview without a
grant. Normal workspace permissions, recipient eligibility and RLS still apply.
The legacy `enabled_sites` table is not a runtime switch after this upgrade.
The migration stops on unexpected function bodies or dormant grants in previously
disabled sites. Review those grants before rollout; do not enable sites in bulk.
Verify the web/API perimeter and the versioned grant and revoke paths with separate
manager and recipient accounts in an approved environment before deployment.
To restore opt-in, use a reviewed forward migration restoring the six previous
function definitions and explicitly review which grants should remain visible.

For local validation, run the document and category preview suites against a
temporary, socket-only PostgreSQL cluster:

```sh
REQUIRE_REAL_POSTGRES=1 npm test -- --runInBand --runTestsByPath \
  __tests__/records/record-member-access-postgres.test.ts \
  __tests__/records/category-preview-decisions-postgres.test.ts \
  __tests__/records/category-preview-upgrade-postgres.test.ts \
  __tests__/records/category-previews-postgres.test.ts
```