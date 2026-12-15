# Launcher coverage for screen-aware tool suggestions

**Ordinary Help now suggests at least one mapped tool on 66 of 88 launcher destinations for a site owner or non-owner admin (formerly 42), and on 56 for an unblocked member (formerly 34).** These are local discovery results, not permission grants, successful tool calls or a deployment check.

## Reproduce

With Node 22 and the existing dependencies in adjacent `market-fit/` and `API/` checkouts, run from `market-fit/`:

```sh
node scripts/docs/screen-tool-coverage.cjs
node scripts/docs/screen-tool-coverage.cjs --json
```

The first command prints role totals and uncovered keys. JSON includes all 88 destinations with canonical href (including tab/mode), resolved guide, Help nav key, host, before/after **tool names** for each role, and independently eligible preset labels. No app server, API request, `.env` file, real credentials, browser, tool execution or build is needed. The API subprocess starts with an isolated environment, inert SDK initialization values and network access blocked at fetch/socket connection. Nothing in the app imports the audit.

## Measured before and after

The workflow-catalog factory produced **86 base definitions**. The projection retained **84 catalog entries**, of which **77** had an ordinary Ask `screenPolicy`; seven workflow entries had no ordinary Help policy. All 77 had a `relevantScreens` array; two (`companies` and `sales_order`) returned `[]`. An empty array means no mapped suggestion, not “use the permission screens instead.”

| Presentation profile | Allowed catalog tools | Destinations with a mapped tool (before → after) | Tool placements (before → after) | Destinations with a mapped tool **or** current authored preset (before → after) |
| --- | ---: | ---: | ---: | ---: |
| Site owner | 77 | 42 → 66 | 102 → 191 | 50 → 66 |
| Admin, not site owner | 76 | 42 → 66 | 101 → 190 | 50 → 66 |
| Member, no blocked screens | 65 | 34 → 56 | 86 → 169 | 41 → 56 |

A placement is one distinct tool on one destination, not an operation inside a tool. A destination counts once however many tools match. Each profile models a ready, verified workspace with access to the destination, both Robots keys and no blocked screens. These totals are not a promise for a particular member, license, feature rollout, location, connector, conversation mode or saved resource. A successful authorized call may require much more than an eligible suggestion.

**The only variable in “before → after” is placement.** The [audit](../scripts/docs/screen-tool-coverage.cjs) uses `getAssistantToolDefinitions('workflow-catalog', undefined, 'workflow-catalog')` and `listMcpCatalog` from the sibling API, as in `src/app/api/workflows/mcp-catalog/route.ts`. It reads [`LAUNCHER_APPS`](../app/config/launcher-groups.ts), builds each destination as the launcher does, and resolves the [layout](../app/config/routes.ts) and [embedded Help key](../app/components/screen-assistant/screen-faqs.ts). Stack and goal groups can repeat the same tile; they do not inflate the denominator. Public storefronts, detail URLs and selected-record actions are not extra launcher entries.

Both columns use the same [web filters](../app/components/screen-assistant/workspace-action-visibility.ts). First apply the full `screenPolicy`: check **all** required screen keys, plus manager/actual-owner restrictions. Then match the destination or its navigation parent. Before, match against `screenPolicy.screens` by omitting `relevantScreens` (the legacy API response shape). After, match against the API's `src/lib/tools/screen-relevance.ts` projection. This is a controlled comparison on the current checkouts, not a reconstruction of prior registrations or presets. Presets are separate task drafts gated on all their declared tools; neither a FAQ nor a preset is counted as a mapped tool.

## Why a match or a gap matters

- **Inventory Movements** gained `catalog_commerce`: Help can explain how to look up the source item. This does not add a stock-movement operation or pass a highlighted row to the conversation. **Orders** lost the misleading `sales_order` placement; `checkout` remains. The legacy CRM tool reads a different order table.
- **Purchase Requests** offers an unblocked member `catalog_commerce`, not the manager-only procurement tools. **Records** offers `record_category` to all three profiles but `record` only to the actual site owner. This is why admin and owner can cover the same destinations with different placement totals.
- **Four destinations differ from an ordinary mapped Help host.** Teleprompter has workspace providers but no workspace layout. The Canvas library uses its own bound assistant when enabled (`list_canvases` and `read_canvas` in its library presets). The Robots tile (`aiWorkspace`) opens standalone Robots; its Help guide is FAQ-only, separate from chat starters. Profile is account-level and has no mapped iframe Help key. They stay in the denominator and contribute zero ordinary placements. No asset selection or Content Creator card is assumed.
- **18 other destinations have no owner/admin placement:** Ads Connectors, Printers, Payroll, Organization Chart, Contracts, Attendance, Purchased Subscriptions, Purchased Library, Connectors, Finance Reports, Chart of Accounts, Payments, Company settings, Visit settings, Attendance settings, Payroll Accounting settings, Billing and Security. Zero means *no reviewed ordinary suggestion for this destination*, not that its UI or another host lacks functionality.
- **Ten further destinations have no member placement:** Suppliers, Procurement Approvals, Procurement Tenders, Procurement Rules, Purchase Orders, Purchase Quotes, Application Secrets, General settings, Procurement settings and Integrations. The JSON report identifies the eligible tools for less restricted profiles; it does not test or weaken the server's restrictions.

When adding a placement, verify the destination's actual data and the tool operation in the handler, not just a similar name. Rerun the audit against both updated checkouts and inspect the changed route rows. For bound-host behavior, authored suggestions and their review process, see [Screen help and suggested Asks](SCREEN_HELP.md).