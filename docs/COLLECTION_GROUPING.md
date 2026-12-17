# Collection grouping

**Group by** changes the presentation of the filtered collection. It is not a filter, a saved view, a request to load every page, or permission to update a row. Closing the page does not save the selection.

## Where to use it

Use the shared control in lists that already have meaningful row sections or board columns. Keep their native grouping first: for example, stage for Deals, company for the Leads table, status for the Leads board, and category for Catalog. Records retains its four built-in options and can suggest visible select and checkbox properties of the active collection. The graph and calendar do not use the selector.

Other integrations include the Campaigns and Content boards, the Content table, Requirements, the task board and grouped task table, Orders, Sales, Shipments, Suppliers, purchase requests and approvals, tenders, and procurement purchase orders. Finder, Order Lines, the reservation lists, Chart of Accounts, and profile event types support grouping without changing their underlying row actions. Finder keeps roles with their person/company; Order Lines keeps bulk actions inside a single order; reservation blocks are never treated as bookings.

Calendars, hierarchies, chronological activity feeds, fixed financial-report subtotals, and flat grids with no native grouping are not interchangeable with these collections. A component name or view enum containing “Kanban” is not sufficient to opt it in.

## Implementation contract

- Provide explicit `GroupingField<T>` accessors for admitted display values. Do not traverse arbitrary metadata, expose hidden template properties, or resolve IDs through an additional request just to generate suggestions.
- `useCollectionGrouping` evaluates **loaded, filtered rows**. It suggests up to six non-default fields with useful repetition, at least two distinct values and no more than twelve. It ignores sparse/near-unique columns, long text, links and email addresses. If the selection is no longer available, the native default is displayed.
- `GroupingSelector` lists suggestions directly after the native options without a heading or divider. A board with one native option and no suggestions does not need a control. Keep real row identifiers for selection, navigation and mutations; never use a group label as an update payload.
- Choosing a grouping never saves an edit. **Moving a card between editable columns does:** the destination supplies the new value for the active field, not necessarily the workflow status. In the shared board use the grip above the card (or focus it, press Space, move with the arrow keys, and press Space again). Buttons and links on the card still perform their own actions. Escape or a drop in the original column does not save an alternate-group edit.
- `GroupableBoard` renders the native board by default. Alternate columns use `CollectionGroupingBoard`, which reveals fifty more already-loaded cards per click. An editable `GroupingField.move` supplies the actual stored value or relation ID and a scoped save callback. Omit it for derived fields and read-only boards. Reject mixed IDs behind the same caption; only accept `Not set` when clearing that field is allowed. Do not send displayed labels, change a financial amount to match a currency, or infer a provider transition from a drag.
- Pass the displayed order when opening details. Keep native status transitions and their validations with the screen that owns them. A rejected save must leave the card in its original group. In demos, for view-only users and when update access is not verified, never expose the new write path.
- Tables with local pagination should group before slicing (see `pageCollectionGroups`). For server-paged collections, only group the returned page; preserve the original total, page controls and access checks. Missing values form a separate group and no input row is discarded.

For example, dropping a requirement into **High** in Priority edits its priority, not its status. In Records, a visible select or checkbox uses the same version-checked property save as the document. A date bucket, an ambiguous relation name, an inventory origin location, and a procurement approval column are not editable destinations. Use the corresponding form or workflow for those changes.

Run the focused Jest suites, e.g. `npm test -- --runInBand --testPathPatterns=grouping`, plus the touched screens’ existing navigation, action and pagination tests. No migration or service credential is needed for grouping.