# Canvas HTTP boundary

The same-origin web routes use the user's verified Supabase client. The
`mf_current_site_id` cookie selects a workspace; it is **not** permission.
`read_canvas_features(p_site_id)` checks current access and rollout. Then each
resource RPC authorizes the row/action for that actor. A present Authorization
header is verified separately and never falls back to the cookie identity.
Delegated requests to these web routes still need the active-site selector.
Cookie writes require an exact matching Origin/Host. Neither demo data nor an
elevated client is used when authorization, feature reads, or migrations fail.

| Request | Contract |
| --- | --- |
| `GET /api/canvases` | Optional `query`, `status=active\|archived`, `limit` (1–100, default 20), `cursor`. Returns `CanvasList`: authorized metadata, an opaque `next_cursor` or null, and site capabilities. |
| `POST /api/canvases` | `{title,html}` or `{title,template:"starter@1",width?,height?,duration_ms?,fps?}`. `action:"create"` and a short `summary` are optional. New ID and v1 receipt, status 201. |
| `GET /api/canvases/:id` | `CanvasSnapshot`. Source is a JSON string, never executable HTML. Optional `version=N` pins a read-only view even when N equals head. Restore is a separate capability. |
| `GET /api/canvases/:id/versions` | `CanvasHistory` (metadata only); optional `limit` and `cursor`. |
| `POST /api/canvases/:id/commands` | `CanvasCommand`. Route binds the target. Clone takes an exact source version and title (201). Replace, patch, rename, restore, archive and unarchive require `expected_version` (200). |
| `GET /api/canvases/operations/:operationId` | Original receipt or rejection, reauthorized for this site and actor. Missing/invisible (404) **does not prove absence of a write**. |

Use the types and runtime schemas in [`../contracts`](../contracts/index.ts).
All responses are private/no-store. Writes require JSON plus a UUID
`Idempotency-Key`. Body framing is bounded while streaming (2 MiB); each HTML
source/patch term is bounded to 256 KiB of UTF-8. Only the database allocates
versions, applies patches, expands the starter and persists receipts/pins.
For changed source containing marker names, the server handles SQL's temporary
HTML5 binding challenge. After attestation it calls the **same** command under
the user identity and original key; neither the challenge nor the attestation
credential is a browser response. `invalid_binding` (422) is a journaled parser
rejection, distinct from a missing or unreadable asset. See [Canvas media](../../../docs/CANVAS_MEDIA.md).
`CanvasRpcArgs` describes the actual RPC names/parameters. No user IDs,
site IDs, URLs, costs, hashes, or attribution fields in command bodies.

## Browser integration

Use `useCanvasTransport()` from `@/lib/canvas/transport/use-canvas-transport`
or `createCanvasTransport({siteId,actorId})` from `@/lib/canvas/transport`.
These attach **deny-only** actor/site preconditions. They cannot override the
verified actor or site cookie. Key mounted state to the actor/site/document,
cancel stale reads, and ignore late resolutions on scope changes. The transport
stores neither drafts nor caches. Explicit top-level methods are also exported
for a caller intentionally acting on the current cookie context.

Generate `newCanvasOperationId()` **once per logical mutation**, before dispatch.
Call `createCanvas(input,key)`, `cloneCanvas(id,version,title,key)`, or
`commandCanvas(id,command,key)`. Source is saved only on a validated
`CanvasReceipt`. `CanvasApiError` exposes the stable `code`, HTTP `status`, and
`current_version` for an authorized version conflict. A `CanvasUnknownOutcomeError`
retains `operationId`: keep the draft and key, then call `getCanvasOperation(key)`.
A null result means still unknown. Do not mint a new key, guess a newer head,
or silently resend a create/clone after response loss. Reads may retry transient
errors; a mutation performs exactly one POST.

The nested revision asset/reference/frame routes belong to the media adapter:
use `withCanvasAccess` for the base gate and independently check the revision,
layer/pin and current source asset access before exposing any media data.

## Offline checks

```sh
npm test -- --runInBand --runTestsByPath __tests__/canvas/http-routes.test.ts __tests__/canvas/http-transport.test.ts
```

These tests cover HTTP validation, auth dispatch, typed projections and ambiguous
mutations using test doubles. They do not apply migrations, verify production RLS,
contact a provider or create workspaces.