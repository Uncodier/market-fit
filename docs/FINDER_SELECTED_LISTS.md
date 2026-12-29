# Finder selected-person lists

The **People**, **Businesses** and **Lists** tabs set the workspace title to
**Search people**, **Search businesses** and **Saved lists**, respectively.
**Lists** is the third sidebar tab.
Selecting it loads the site's lists. Opening a list keeps the
tab active and displays its members in the people table. Membership remains
exclusively provider person IDs.

## People pagination

Live searches, including reruns of saved filters, page through role records
(`total_search_results`), not unique people (`total_persons`). If neither
response supplies the record count, the validated people count is used.
Enrichment still uses the distinct people count. Saved membership pages use
the list's own member count instead.

Search resolves the filters and requests totals once. Page changes submit only
the zero-based role search with the same resolved filters and a fresh session
check. Editing the sidebar does not change the active query until Search is
pressed. Do not replay metered POSTs automatically. Provider refusals carrying
the API service-error envelope are not workspace access denials.

## Business search

`POST /api/finder/businesses` goes through the shared authenticated Finder
proxy to the API repository. Deploy the API handler before switching the web
proxy. Only the API uses the existing `GOOGLE_CLOUD_API_KEY` from regional
lead generation. Enable Places API (New) for that key; no Google key belongs
in the web environment. The API verifies the bearer, site membership, location
restrictions and `select` or `insert` permission before any provider or CRM work.
Search uses the API's Places Search price per request. Lead creation and live
details are not new searches. Phone and website fields affect Google billing.
Each page uses the original filters and one Text Search token per active area;
no total is inferred. Enter or paste up to five postal codes, separated by
commas, semicolons or line breaks. Each distinct code issues its own metered
request. Finder checks returned postal codes (ignoring spaces, case and hyphens),
omits missing or mismatched codes, and deduplicates by Place ID across pages.
Ranking and page size apply per code, not to the combined table. Results are
not exhaustive. A Google region influences formatting and is not a hard boundary.

The cards follow the [Places Text Search API](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places/searchText).
The local `google-place-types.json` allowlist contains the 478 type identifiers
from [Table A](https://developers.google.com/maps/documentation/places/web-service/place-types#table-a)
as checked on 2026-12-21. Type filtering accepts one type, with optional strict
matching. A category alone supplies the text query when the name is empty.
Additional filters include opening status, future and service-area businesses,
rating, price, ranking, language, region, circle or rectangle bias, rectangle
restriction, EV connectors and minimum charging rate. Optional travel summaries
require an origin or a Google Routes encoded polyline and can increase billing.
API keys, field masks and paging tokens are not editable search parameters.

The row menu and page selection toolbar offer **Find people** and **Add as lead**.
**Add to list** is available only for people, not businesses.
Initials provide a business avatar without a photo request.
**Find people** runs a separate, credit-consuming current-role
search. Domains are deduplicated across branches. Businesses without a usable
domain require one exact organization match. Mixed selections use separate
domain and organization ID searches, each with its own totals. Unresolved
employers are skipped; an empty filter never runs a people search. Review
matches and select people before saving to a new or existing list. A business
Place ID is never a list member. The business selection resets on a new results
page, a fresh business search, clearing filters or switching tabs.

**Add as lead** requires `insert` and uses the user-scoped client. Bulk saves
run sequentially and leave unsuccessful rows selected for retry. A deterministic
site/place UUID makes retries safe. The lead has no person and retains the Place
ID in `company.google_place_id`. The web app tries organization autocomplete by
domain and then by name on a miss. A unique independent suggestion supplies the
provider organization ID (`company.id`, not the CRM `company_id`) and an optional
domain for website fallback. The verified branch name is used even without
a directory match. Search terms are never used as a lead name.
Business leads, including legacy references, open in Company and request live
information after a visibility check. Switching detail tabs reuses that view;
ordinary leads still open in Info without a Places request.

Deploy the API first. All new business leads use a verified Place Details
request to persist the branch name, phone, address, website and category when
available. No site-specific configuration is required. Failed lookups leave
the row available for retry. This may incur Google charges. It does not backfill
existing records, overwrite manual changes or grant call consent.
Creating a business lead needs no new worker. Before rollout confirm that the
intended use, public terms, privacy policy and attribution meet the applicable
[Google Maps terms](https://cloud.google.com/maps-platform/terms) and
[Places policies](https://developers.google.com/maps/documentation/places/web-service/policies).

## CRM status in results

Apply `20261223010000_finder_lead_summaries.sql` before deploying the status UI.
The authenticated `finder_lead_summaries` RPC checks site read access and runs as
the caller with RLS. It returns counts by status for up to 100 visible targets,
and a link ID only for single-lead buckets. It does not read the private persons
table, call a provider or consume search credits.

People, employees and saved list members show their own status under the name.
Matches use a linked lead ID or the provider person ID in the Finder snapshot.
For older records without provider identity, matching requires both name and
company. Company summaries count each visible contact lead once, including the
current person when applicable. Business leads with a Places ID are separate
from contacts. Company matching prefers Place ID, then provider organization ID,
then employer domain, then exact case-insensitive name. Branches can share
contacts, and name-only matches cannot disambiguate homonymous companies.
Failed reads show a retry rather than claiming that no leads exist.

## Person selection

Finder's selection toolbar exposes three distinct operations:

1. **Add to list** appends selected provider person IDs to an existing accessible
   list for background enrichment.
2. **Create list** saves a new named list containing only selected people, not the
   complete search result or its filters.
3. **Enrich selected** invokes the existing immediate person enrichment flow.

The first two operations persist at most 100 selected IDs per request. They do
not spend provider credits or run enrichment in the browser. Background processing
depends on the configured dispatcher, enabled site enrichment and available credits.
Selected-only lists are not hydrated as empty provider searches.

## Boundaries

The same-origin proxy authenticates and checks site capabilities, input size,
provider ID syntax, list ownership through RLS and insert/update permission.
The API independently verifies the bearer and calls atomic authenticated RPCs.
Receipts scoped to actor/request UUID prevent duplicate creation or repeated
membership insertion after an uncertain response. Client retries reuse the request
UUID for unchanged payloads; confirmed saves clear only the submitted selection.

`restrict_to_assigned_only` applies to destination lists through the existing
ownership migration. Membership creator attribution comes from the authenticated
actor, never a browser-provided owner. Background work must use persisted creator
attribution and preserve its execution budgets and checkpoint ownership.

## Rollout

This feature requires matching web, API and Workflows deployment, plus forward
membership and consumption migrations, in order:

- `20261117220000_finder_selected_list_members.sql`
- `20261117221000_icp_selected_people_consumption.sql`
- `20261117221100_icp_selected_people_dispatch.sql`
- `20261117221200_icp_selected_people_claim_payload.sql`

Copies in API, web and the canonical schema repository describe the same four
changes, not separate migrations to run repeatedly. No remote migration or deployment is
authorized by the UI implementation alone. Existing ownership migration application
does not install selected-list membership tables or background consumers.

Offline web regression coverage:

```bash
npm test -- --runInBand __tests__/app/people __tests__/api/finder-businesses.test.ts __tests__/api/finder-proxy.test.ts __tests__/api/saved-list-members.test.ts __tests__/app/services/finder-api-client.test.ts
```

Provider-backed acceptance must be verified separately in an explicitly selected
environment; offline tests do not demonstrate live enrichment or production rollout.

Appending to a historical completed search list preserves its cursor, but may
resume the next search page after selected entries are processed if provider
exhaustion was never recorded. Selected-only lists never run provider search.
The picker shows only RLS-accessible lists; write authorization is rechecked on
submission. Saved lists use the same result table, toolbar and pagination as
search, with Processing, Outcome and Lead columns for their persisted members.
For filter-based lists this shows explicitly appended people, not a reconstructed
history of search pages. Opening a filter-based list with no saved members runs
its original filters automatically and may consume search credits. If the list
already has members, **Run saved search** remains optional. Opening a list never
starts enrichment. The breadcrumb identifies the open list; its parent returns
to **Lists** on desktop and mobile. Generated leads link to their detail pages
only when the member's persisted lead is accessible under RLS. Existing leads are
not matched by name or automatically interpreted as completed processing. Missing
profiles retain the exact provider ID; completion can include `no_match` or
`needs_review`, not only generated leads.
Removing members is not part of these buttons.

Pregenerated selected-person lists share the responsive result frame with search
results, preserving workspace/sidebar offsets, the desktop filter toggle and the
mobile return to **Lists**. Session initialization and same-user token
refreshes do not cancel loading, retry or pagination. Sign-out or an actual actor
change retires in-flight reads and clears displayed members, including when the
original actor signs back in before a stale response arrives. Result transitions
clear row selections and pending confirmation dialogs. List saves and enrichment
recheck the result/session scope after auth resolution and before sending. Already
accepted requests are not cancelled; a retired batch sends no additional people.

`GET /api/finder/lists/[id]/members?site_id=...&page=...` verifies authenticated site
access (including unrestricted location access), then the visible parent and its
25-member page using the caller's RLS. It does not read global `persons` records
or use service credentials. Display fields come from the same-site, RLS-visible
lead linked to the member. Its optional Finder snapshot must match the exact
provider identity; role and company details are matched by organization identity.
The response excludes raw documents and contact fields. Members without an
authorized linked lead retain their provider ID, even if a global profile exists.
Reading saved membership requires no migration, worker change or provider expenditure.
The displayed processed count comes from completed membership, not historical
aggregate search counters. This UX consolidation does not repair worker incidents
or reconcile existing inconsistent data.