# Records schema and relation repair

**Status:** Local implementation; Records migrations applied and verified on linked
Makinari (`public`) on 2026-11-11. Not a
template-pack installer or approval to release sensitive business schemas.
**Date:** 2026-11-10.
**Follow-up:** [Recoverable Trash and reviewed repairs](RECORDS_TRASH.md) supersedes
the original delete-category restriction and request-time-only version check below.
**Design:** [Template catalog](UX_PERSONALIZATION_RECORD_TEMPLATES.md) and
[review findings](UX_PERSONALIZATION_RECORD_SCHEMA_REVIEW.md).

## Implemented application changes

- Records list defaults to all dates, matching the relation sidebar's loaded
  inventory. Date filtering is explicit and can be cleared with All time; choosing
  a category/relation resets pagination. Load failures show an error/retry instead
  of the successful-empty state. This is a presentation repair, not a data migration.
- Relation targets use an allowlist. Sales orders resolve through `sale_orders`;
  suppliers have a dedicated `suppliers` target. Unknown tables and `person` are
  unavailable; no historical UUID is reinterpreted as a Lead, person or profile.
- Shared company choices are derived from readable site-associated Leads, Deals,
  or Suppliers. Companies are never queried with a nonexistent `site_id` column.
- Internal relation fields can declare `targetCategoryId`. Picker, preview and
  write validation enforce the expected site/category rather than treating every
  Record as interchangeable. Legacy generic Record links remain generic.
- Site/category changes invalidate picker requests; late responses are discarded.
  Selected IDs are re-read within the same boundary, not restored from stale cache.
  Failed/unsupported reads have explicit form errors, not successful empty results.
- Preview actions require site context and authorization; callers supply actual
  record/current-site context. Composite target keys avoid ambiguous UUID aliases.
- `field.name` remains the immutable storage key. Optional `field.label` changes
  form/editor presentation without renaming stored data or relation keys. Existing
  names are not translated or silently migrated to new identifiers.
- Number zero remains visible, new date values use local calendar `YYYY-MM-DD`,
  legacy timestamps remain readable, booleans distinguish unset/false, and enum
  inputs accept configured options only. Relations select existing entities only;
  entity creation is a separate authorized workflow.
- Server Actions validate declared scalar types, bounds, requiredness, table rows,
  relation UUIDs, target existence/readability, same-site scope and optional target
  category. Staff links use active enabled membership `user_id`, not the row ID.
- Drafts allow missing required values so the existing title-first creation flow
  works; supplied values are always validated. Non-drafts require complete fields.
- Category changes preserve existing keys. The original deployed guard blocks
  contract changes on any populated category. The local value-aware replacement
  described below checks only the affected fields. Unknown legacy values can
  remain unchanged; new undeclared data/relations are rejected, with a limited
  compatibility allowance for known AI-feedback metadata.
- Record updates now compare the caller's loaded `updated_at`, not merely a version
  fetched at save time; stale editor saves return a conflict.
- Category deletion now atomically trashes the active subtree and records, with
  selective batch restoration; it no longer refuses populated collections.
  Relation-history queries validate the configured field and treat its name as
  a JSON key, never as a client-provided SQL or PostgREST expression.

## Table cell previews

Select values and their picker options appear as chips. The Status column, its
picker and status group headers use chips with the existing status colors. A boolean checkbox shows
checked, unchecked or a dash (unset); toggling or clearing it uses the existing
version-checked save. Focusing a checkbox does not write. Demo rows are read-only.

Image URLs show a leading avatar; other file URLs show a filename and type icon.
Notes and long-text fields recognize inline Markdown images, quoted HTML image
sources and bare image URLs. Previews inspect at most the first 16,384 characters,
deduplicate sources and mount up to three overlapping 24px images per cell. A `+`
indicates another distinct source was found within that window. Editing uses the
full original value. Preview classification does not request MIME metadata or use
a server image proxy; the browser lazy-loads supported images from their source.
An extensionless file URL without a format hint gets a generic file chip.

In both All records and a category, the first visible AI-preview field with a
saved value supplies one lazy avatar before the row title. The table and Kanban
request the same site-scoped 400px generated rendition; 24px is the table's
display size, not another generation size. A cache miss goes through the existing
authorized workspace image route. No additional record or template query is needed.

### Record document and category properties

In the record document, edit the large title or a property's **value** to change
that record's draft, then use **Save**. Editing the **property name** instead
opens category settings. Renaming, adding or reordering a property applies to
every record in that category without saving or discarding the current draft.
Drag the reorder handle, or use **Move up** / **Move down** in the property's
menu. **More property settings** opens the category template at that field.
These controls require category update access. Title and Status are built-in,
not reorderable category properties.

### Select option colors

Select fields assign different default chip colors to their options. The option
editor offers a color choice when adding or editing an option. Colors are
presentation metadata on the category template, not replacements for stored
option values. A color-only edit does not rewrite any records.

### Multiple selections

In the Select field's options, turn on **Allow multiple selections** to keep
more than one choice on a record. The default is single selection. Turning it
on preserves an existing choice (including labels containing commas); editing
the value stores the selected labels as a JSON array, not delimited text. A
required field needs at least one choice before the record leaves draft status.
Table and board grouping use single-valued fields only.

Changing the setting on a saved field uses the template compatibility check
and requires an owner or admin without assignment or location restrictions.
To return to single selection, clear any populated arrays first (make the field
optional if published records need to be cleared). No choice is silently
discarded, including in trashed records. Install the forward
migration `20261217010000_records_multiselect.sql` on top of the verified Records
many-link migrations before enabling multiple selections; the app checks
`records_multiselect_ready_v1()` and leaves single-select workflows independent.
It is installed on shared Makinari. Single-select writers must keep sending a
scalar (not an array); categorized data or status edits use READ COMMITTED.

### Category pages

Opening a category starts at the document header: cover/icon and page actions,
the full wrapping title, category notes, then immediate subpages in sidebar order.
The active records view follows these blocks. Blank editable notes have an inline
placeholder directly under the title; a reader sees no placeholder. Notes never
require a pull-to-reveal gesture or move above the title. Subpage links open the
child as its own page; a parent's table only contains its own matching records.
In table view the document scrolls behind the translucent workspace top bar and
Records toolbar. At scroll start, and when scrolling an item into view, the pane
reserves the height of both bars, including wrapped controls. An embedded
artifact with no chrome reserves no header space.
When there are none, the table and its pagination are omitted. An empty category
keeps its notes and subpages without an empty-state card. **New Record** in the
top bar can still create the first row. A filter with no matches has an inline
clear action that stays in the category. These reads require no new migration.

In a writable category, use the **+** line below the notes, or press `/` in an
empty notes paragraph, to insert a block. **New entry** creates and opens a draft
record in this category. **New page** asks for a title, creates a direct child
category, and refreshes the parent's Pages list. Opening or dismissing the menu
does not create anything. Choosing a block saves edited notes first; if saving
fails, the draft stays open and nothing is inserted. A slash within normal text
is not a command. This uses the existing Records creation actions and does not
require the header presentation or drag-to-nest migrations.

The header uses the existing version-checked category update for its icon. Cover
presets and category discussions require the separate forward migration
`20261217030000_record_category_presentation.sql`. Covers are built-in styles,
not external image URLs. Discussion reads are on demand. These controls do not
replace document notes and do not grant access to an otherwise hidden category.

### Sidebar category order

With a mouse, drag the category name in the Records sidebar. Release over a sibling to change
the order, or hold over the intended parent for 1.2 seconds. The parent opens
and shows an indented drop area, including when it has no children yet. Release
on the highlighted parent or its drop area to move the category and its subtree
inside. Hovering alone does not save. Leaving the target disarms it; Escape
cancels the drag. A category cannot be placed inside itself or a descendant.
The disclosure arrow appears on row hover or keyboard focus, and remains
available on touch devices. Clicking it expands or collapses without selecting.

With the keyboard, focus the name, press Space, use the arrow keys and press
Space to reorder siblings. Touch dragging also reorders siblings. To change
the parent on a touch screen or without dragging (including
moving back to the root), use **Edit template → Parent Category → Save Template**.
Relation filters, All Records and Trash are not drop targets. The table's row
sort is unchanged. Category order and hierarchy are shared within the workspace.

The forward migration `20261216235000_record_category_sidebar_order.sql` must be
applied before reordering is enabled. Existing rows need no position backfill;
unpositioned siblings follow the positioned ones in creation order. Readers,
demo sites and older databases still render the sidebar without drag controls.
Dropping within a list of 2–1,000 siblings submits one version-checked order
change; normal saves patch the changed category positions without rereading
records. A conflicting sibling order requires refreshing categories, not silently
replaying the drag. The migration supports the original category lifecycle guard
used by Makinari; it does not require installing the blocked lock redesign.
See the [shared Makinari verification](DATABASE_MIGRATIONS.md#records-multiple-link-authoring).

Nesting by drag requires the separate forward migration
`20261217020000_record_category_reparent.sql`, after the sidebar-order migration.
The move checks both category versions, uses the caller's permissions and clears
the moved row's old sibling position. Existing destination siblings keep their
order; unpositioned categories use the creation-time and ID tie breakers above.
Local implementation and tests do not mean this migration is installed on a
remote workspace. Do not substitute an unguarded update if the RPC is missing.

## Database migration: applied to linked Makinari

`supabase/migrations/20261111032000_records_relation_admission.sql` adds a
`SECURITY INVOKER` trigger for relation admission on direct inserts and changes to
relations/category/site. It uses the caller's target SELECT permissions, the
allowlisted table mapping and same-site/category checks. It rejects new unsupported
person references and preserves unchanged historical opaque links on updates.
It also adds a narrowly scoped, execute-revoked `SECURITY DEFINER` category trigger
that checks for populated categories including RLS-hidden records and rejects
destructive/tightening field changes. It returns no record data or extra privileges.
The local follow-up validates category definitions on insert/update: unique field
IDs/storage names, supported types/targets, valid bounds/options and record-only
category constraints. New `person` definitions are refused; legacy nullable
templates/values and unchanged legacy links retain explicit compatibility paths.

It does **not** change existing RLS, assignment rules, location restrictions, or
category foreign-key deletion behavior, and it does not rewrite existing rows.
The four renumbered Records migrations were applied to linked project
`rnjgeloamtszdjplmqxy` at 03:15:48 UTC on 2026-11-11 and independently verified at
03:16:13 UTC. No customer records were trashed/restored. Other destinations still
require explicit approval; do not replay applied migrations.

## Deleting and restoring category fields

In **Edit Category Template**, **Delete field** removes a saved field from the
active properties, forms and Insights without permanently deleting its values
or migrating records. Unsaved fields are discarded. The retained definition keeps
the same field ID, storage key and type with `hidden` metadata in
`template_fields`. Deleting a required field makes it optional. If the field
was the primary date for Insights, the category falls back to record creation
date.

Use **Deleted fields → Restore** to show the field and its saved values again.
Restored fields are optional unless made required separately. Hidden definitions
still count toward the existing template limit and reserve their storage keys.
This is a presentation operation, not a permission change: existing assignments,
RLS policies and the persisted data remain in place.

## Value-aware field edits (local only)

`20261124010000_records_field_value_compatibility.sql` replaces the installed
category trigger function without rewriting stored records or changing RLS. It
checks actual values in the same site/category, including hidden and trashed
rows. Empty fields can be removed, retyped or retargeted. Text, description and
select can switch without conversion when stored values meet the new rules.
Compatible bounds, unused option removal and requiredness changes also succeed;
missing required values only block non-drafts. Zero and false count as values;
tables with no rows do not. Edits that check hidden values require an owner or
admin without assignment or location restrictions. Presentation edits and
changes that only relax constraints do not check record values.

`20261124011000_records_schema_write_fence.sql` adds a user-scoped save RPC.
It compares the template used for validation under the Records site lock,
checks the document version on updates, and preserves the table's RLS and
column admission triggers. The category editor compares its original category
version and returns a conflict rather than overwriting a newer template.

Apply both migrations on an approved target before deploying the application.
Verify the installed category and record trash write guards use the same site
fence. Direct Data API scalar writes retain their existing validation limits;
the new application save path does not replace all record writers. The isolated
PostgreSQL suites do not establish full target integration or browser acceptance.

## Relation cardinality (local migration, not deployed)

In both the template editor and the table's **Add property** menu, a new
**Relation (Categories & entities)** starts with **Record categories** and
**One link**. This links to categories themselves; it does not replace the
record's owning category. For example, to link an invoice to individual
projects rather than to the Projects category, choose **Records in a category**
and then **Projects**. Existing relation targets (including the historical
implicit Lead target) do not change.

Like [Notion's relation property](https://www.notion.com/help/relations-and-rollups),
the target and the number of links allowed per source record are separate
settings. Records offers multiple links with a visible limit of 100 instead of
an unlimited list. Links are one-way: no reciprocal field or rollup is created.
The template and record editors distinguish member links from assignments:
multiple member links do not grant assigned-only visibility. A single member
assignment can qualify a user under the existing access policy. Other location,
membership and permission checks still apply in both cases.

`20261211220000_record_relation_cardinality.sql` keeps omitted cardinality and
`"one"` as a single UUID string. For a new value in `records.relations`, either
cardinality accepts an omitted key. A single link may also be cleared with
`null` or `""`. `"many"` accepts an array of at most 100 distinct UUID strings;
clearing the last link writes `[]`. UUID case does not affect uniqueness.
Required relations must be nonempty on non-drafts, including when only
`status` changes. Legacy `person` fields cannot become multi-value.

Cardinality changes use the existing unrestricted-admin/owner schema check,
including hidden and trashed records. There is no automatic wrapping,
unwrapping or backfill. A missing key, JSON `null`, `""` and exactly `[]` all
represent zero stored links: templates may switch cardinality, delete the field,
or retype it without removing those keys. Both cardinalities read these as
empty. A later save in the same site and category may retain the exact old
sentinel, even on a now-vacant relation key, without bypassing requiredness.
This is not permission to write a fresh `[]` for a scalar or unknown field,
or fresh `null`/`""` for a many field. Nonempty links (including singleton
arrays) block incompatible schema edits. To preserve them, add a separate
field and plan a reviewed data migration.

The trigger checks newly assigned IDs as a set per field under the caller's
SELECT policies. Internal targets must be active, same-site and, for a record
field with `targetCategoryId`, in that category. Retained IDs may be reordered
or removed after visibility changes; moving the source record to another
category rechecks assignments. Admission is not a foreign key, nor permission
to read a target later. The migration does not change assignment policies:
array elements do not become top-level scalar assignments. Confirm the
installed assignment policies, target column types and the shared Records
write fence before rollout; the focused test uses a disposable local schema.
Direct relation admission requires READ COMMITTED so a writer cannot use a
stale transaction snapshot after another transaction changes the template.

`20261211221000_record_relation_uuid_identity.sql` stores new assignments as
lowercase UUIDs. Old values need no backfill: labels, filters and history match
the UUID regardless of case. Resubmitting the same legacy scalar keeps its
original spelling so it cannot change assignment visibility. The invoker-only
history RPC checks the category and field and reads source rows through RLS,
200 matches per page; more than 1,000 matches returns an explicit error rather
than incomplete metrics. Only a missing RPC permits a legacy scalar fallback,
bounded to 1,000 readable rows in the category. Authorization errors never
trigger a fallback.

Roll these three migrations out in timestamp order: cardinality, UUID identity,
then `20261211222000_records_many_links_capability.sql`. The authoring UIs enable
multiple links only after a positive `records_many_links_ready_v1()` response.
The category write actions check again server-side; the database gate rejects
many-link template writes if a required guard has been disabled or replaced.
Missing readiness does not convert existing links or disable single-link fields.
When changing these guards later, version the readiness check in a forward
migration. Validate the create → save two links → reopen → clear → switch to one
workflow on a disposable QA target before deploying the feature.

## Remaining release gates

1. JSON links are still not foreign keys. Reverse integrity for target deletion,
   reclassification, membership disablement and company-association removal,
   including concurrent changes, requires a separate database design.
2. The migration validates relation admission, field definitions and populated
   field contracts, but not scalar record values/requiredness through the direct Data API.
   Direct writers do not carry the application's template snapshot. The follow-up
   Trash migrations prevent physical category deletion and
   convert permitted record DELETEs into recoverable trash.
3. Existing assignment RLS matches user UUIDs inside relation JSON; attribution and
   assignment remain coupled. Existing location restrictions deliberately block
   some linked-record/category journeys. No service-role or permissive fallback
   was added. Changing those policies needs an explicit authorization design.
4. The 52 business templates remain a specification. Installation/version registry,
   template-to-category provenance, cross-record clinical/academic rules, additional
   review/content/recipe links, and requiredness variants are not generated here.
5. Clinical, academic and other sensitive packs remain blocked on identity,
   retention, audit, file, AI/embedding, search and export controls. This repair does
   not certify compliance or authorize real sensitive data.
6. New company association searches are bounded and fail closed if too large;
   unrestricted cross-tenant company selection is intentionally not restored.
7. Display-label adoption outside the form/editor is incremental; immutable names
   remain valid labels for existing graph/history consumers.

## First-save version stability

Previously, saving a regenerated summary and embedding also advanced
`records.updated_at`. A background job could therefore invalidate the version
loaded by the editor without changing its title, fields, relations, or status.
The forward migration `20261123174000_records_document_modified_at.sql` keeps
the editor's version stable for derived-only writes. Real document and
lifecycle changes still advance the version. Each write still compares the
exact loaded timestamp. The detail editor and inline property editors reread and retry a stale save
only when a three-way comparison can preserve both documents: different
scalar fields, data keys, and relation keys can be combined; concurrent edits
to the same value or a changed template do not overwrite the stored value. There
are at most three write attempts per save, including retries for transient
database lock contention. Diagram writes still use their own revision guard.

`__tests__/records/record-document-version-postgres.test.ts` reproduces the
false conflict and verifies the first conditional write after indexing, using
an isolated PostgreSQL instance. The migration has not been applied remotely.

## Field presentation types

The table keeps Title first, category properties in template order, and Notes,
Status, and Created At last (before the add-property control). The category
editor and table's add-property menu offer Team member and Currency directly.
Team member is stored as a relation with `relationTarget: "team_member"` and
uses the existing membership and avatar behavior. Currency is stored as a
number field with `currency: { code, display }` in the category template.
Changing Number to Currency or back does not change the record value or its
storage key. Currency formatting uses the display locale and does not convert
or round the stored amount.

Kanban and Calendar resolve team member names once per view in bounded batches.
Kanban shows a stack in the card footer and uses the member's avatar on grouped
columns without repeating that member in every card. Calendar uses one avatar
plus an overflow count. The category browser shows record counts and a clear
action alongside the active member filter, and supports searching longer lists.

Record editors and Kanban use the same built-in status options: Draft,
Published, Active, and Archived. Published and Active are distinct persisted
values. Existing custom statuses remain visible and are not rewritten.

## Category emoji picker

The picker loads the bundled catalog on demand. It includes all 3,944
fully-qualified Emoji 17.0 sequences plus 9 components from [UTS #51 test data](https://www.unicode.org/Public/17.0.0/emoji/emoji-test.txt).
Search uses names and English and Spanish annotations from [CLDR 48](https://github.com/unicode-org/cldr/tree/release-48/common),
including derived annotations. The upstream data license is in
[`licenses/UNICODE-3.0.txt`](../licenses/UNICODE-3.0.txt). Rendering depends on
the device's emoji font; the selected Unicode sequence is stored unchanged.

## Validation commands

The dedicated [Records E2E suite](../specs/tests/records.md) covers real browser
and Data API journeys, with separate reporting for each layer. It was prepared
for offline validation; no QA browser execution is authorized until a disposable
target is supplied. Accessible field groups and template-edit labels support
deterministic selectors; relation option lookup is disabled while active site
and loaded record site disagree.

Use the repository's npm runtime:

```bash
npm test -- --runInBand __tests__/records
npm run typecheck
npm run test:e2e -- --suite records --list
npm run test:e2e -- --suite records --validate
```

The relation-admission suite starts a disposable socket-only PostgreSQL cluster
when `/opt/homebrew/opt/postgresql@17/bin` exists (override with
`RECORDS_TEST_PG_BIN`). It does not use application database credentials. Its
same-site, wrong-category, RLS denial, member, company, person and rerun cases
exercise the migration locally; they do not prove full remote policy integration.

No production build or browser E2E against an unspecified environment is required
or authorized by this guide. Refer to the task handoff for actual test counts and
pre-existing lint findings.