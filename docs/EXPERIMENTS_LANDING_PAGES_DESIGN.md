# Experiments: on-demand landing pages

**Status:** Proposed MVP, not an implementation or deployment report.

Capture one authorized public page and use AI to edit copies for different
audiences. Serve the best published version immediately on a customer subdomain.
Visitors never wait for generation. Tracking measures the result rather than
rewriting the original website.

## User experience

The customer connects a verified HTTPS subdomain such as `landing.example.com`.
In Experiments, they choose a source page, landing path, conversion goal and
personalization dimensions such as industry, company size and language. They set
a generation budget and choose manual approval (default) or automatic publication
after validation.

Each experiment groups its original and variants. The detail view shows previews,
AI editing, unmet requests, generation status and conversion results. Operators
can pause publication or roll back to a previous revision.

## Delivery and generation

Example: `https://landing.example.com/demo?industry=restaurants&size=enterprise&lang=es`.

1. Resolve the verified host and path to a site and experiment. Normalize only
   configured dimensions and values. Parameter order and tracking IDs do not
   create distinct variants.
2. Select an exact published match, otherwise the closest compatible published
   variant, otherwise the approved original. Require a safe default before launch.
3. Serve HTML at the requested URL without redirecting to Storage. Record the
   revision actually served, not the requested variant, for attribution.
4. On a miss, an authorized background worker may generate the exact variant.
   Subsequent requests use it only after validation and publication. If generation
   fails, the existing page remains available.

For example, an enterprise restaurant request in Spanish can use the generic
Spanish restaurant page while the enterprise version is prepared. Filter by site,
experiment, source revision, language and audience eligibility **before** ranking
by matching dimensions. Never use another account's private content as a fallback.

`&generate=true` is a hint, not permission to spend credits. A public GET cannot
authorize generation or publication. Use an authenticated generation request or
a preconfigured demand policy with rate limits, quotas and a budget. Deduplicate
active jobs by experiment, source revision and normalized parameters so concurrent
requests produce one job. Never pass arbitrary query text as AI instructions.

## AI editing: keep `writeOnRemoteFile`

The backend copies the closest compatible revision or the original into an
isolated draft. The agent edits the draft, not a live page.

| Proposed operation | Purpose |
| --- | --- |
| `cloneWebsite` | Capture one approved page per source revision, not the entire site per variant. |
| `readRemoteFile` | Read the authorized source or draft. |
| `editRemoteFile` | Prefer targeted, unambiguous replacements for copy, CTAs and individual sections. |
| `writeOnRemoteFile` | Write a complete draft file for substantial layout changes or new CSS. |

The server authorizes each operation and resolves file paths from the site,
experiment and draft. The agent cannot choose arbitrary Storage paths, overwrite
originals or published revisions, or publish directly. Existing sandbox file tools
operate on temporary files; the proposed tools use Supabase Storage instead.
No permanent sandbox, repository or deployment per variant is required.

## Storage, publication and measurement

- **Private Supabase Storage:** keep immutable source snapshots, isolated drafts,
  versioned HTML and optional CSS, images, previews and manifests. Reuse approved
  public assets where possible. Do not overwrite a published object in place.
- **PostgreSQL:** index normalized parameters, source and parent revisions, status,
  object paths and the current published revision. Reuse `experiments`; add variant
  metadata and durable job tracking where not already available.
- **Delivery route:** resolve only published revisions. Cache public HTML by site,
  experiment, variant and revision. Switch the publication pointer after validation;
  roll back by selecting a previous approved revision. Never cache private previews
  as public pages.
- **Tracking:** with applicable consent, record requested dimensions, match type,
  actual exposure, variant revision and conversions. Verify attribution across the
  landing and original domains. Differences between audiences alone do not prove
  A/B uplift; that requires controlled assignment.

## Compatibility and launch checks

Capture rendered HTML in an isolated browser from verified, authorized public
URLs only. Validate redirects and resource destinations, strip private data and
unapproved scripts, and normalize links and asset references. A subdomain is a
different origin: fonts, APIs, cookies, forms and framework hydration may not work
unchanged. Keep login and checkout on the original site.

Before publication, validate allowed content, brand claims, desktop and mobile
rendering, assets, links, forms and conversion tracking. Test exact, closest and
original delivery, concurrent misses, failed generation, tenant isolation and
rollback. A full site crawler, persistent DOM map and live DOM replacement are
outside the MVP.
