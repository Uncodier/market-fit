# Assistant stream and turn recovery (offline)

## Is there a ten-second acceptance timeout?

**No for a dispatched Robots Ask; yes for its old session preflight.** The
[browser API client](../app/services/api-client-service.ts) used to stop waiting
after 10s for local session lookup, before sending anything. Recovery after a
proxy refusal also stopped waiting for the session after 10s. Neither timer
measured time from POST to the SSE `accepted` event.

| Stage of an ordinary Ask | Local limit and owner |
| --- | --- |
| Prepare selected context | The send handler waits up to 60s for the context read, before dispatch. A late result cannot start a send after timeout. |
| Get a browser session | Up to 30s total for lookup, including at most one repeat after a **settled transient** auth error. The locked Supabase Auth SDK can itself schedule token-refresh attempts within a 30s window. A stuck SDK call is not raced against another lookup; its late completion cannot send the message. |
| Wait for HTTP headers | 75s per eligible browser POST by default. The [proxy](../app/api/robots/instance/assistant/route.ts) checks access and takes admission leases before forwarding; it allows up to 60s for ordinary upstream headers. A caller-specified transport timeout is not reset on retry. |
| Read SSE | The header timer is cleared. The [stream reader](../app/services/api-event-stream.ts) hands off after 45s of silence and caps draining at 13 minutes. Neither a timeout nor `accepted` proves the workflow ended. |

The [admission helper](../app/services/assistant-admission-request.ts) is the
only owner of an automatic **POST** retry. A keyed turn may get one more attempt
only after the same-origin proxy responds `401` or `503` with its own
`x-assistant-not-started: 1` header **before forwarding**. The proxy does not
pass that header through from the executor. The client honors `Retry-After` up
to 5s (longer means no retry), checks the current turn and actor, and refreshes
the session only for a marked `401`. It allows up to 30s for this recovery and
uses the original serialized body and `request_id`. The first refusal, backoff
and auth recovery do not consume the second attempt's default header budget.
The outer composer send loop does not retry again. A busy `409`, denied `403`,
unmarked `503`, loss of headers, or disrupted stream does not trigger a resend.
When execution is uncertain, follow the original turn's status as described below.

**Evidence and limits.** Run the [deadline tests](../__tests__/app/services/assistant-admission-deadlines.test.ts)
and [admission tests](../__tests__/app/services/assistant-api-client.test.ts) with
`npm test -- --runInBand __tests__/app/services/assistant`. They use mocked auth,
fetch and Jest time, not production timings. Separate proxy tests check marker
provenance and lease cleanup. The proxy requests `maxDuration = 800` seconds
and budgets 790s from request entry. In the local sibling API source, the
ordinary route claims the submission and awaits `start(runAssistantWorkflow, …)`
before `response-stream.ts` emits `accepted`. That Vercel Workflow and its
750s default terminal-stream timer are separate from the browser's header wait.
None of these source values establish deployed hosting/gateway limits, worker
retry settings, database timeouts or provider latency. Those were not measured
or changed here. These budgets are not for private screen turns, a card Run,
or the separate `robot` workflow activity.

## Following the original stream and turn

Run from the repository root with the locked dependencies and the matching
Chromium and WebKit binaries already installed:

```sh
node --test scripts/e2e/assistant-stream-browser.test.cjs scripts/e2e/assistant-reload-browser.test.cjs
```

The stream test uses browser `fetch` and a loopback HTTP server. An `accepted`
event releases the composer; it is not proof of completion. If the stream sends
no bytes for 45 seconds, the send path can return while the connection continues
draining. That handoff does not itself trigger a status read or a second POST.

The reload test exercises the React send hook with an open stream and a
tab-scoped receipt. Receipts hold up to 32 references for 24 hours; they do not
store prompt text or grant access. Reloading restores the original request ID
and idle time. A fresh mount or a repeated click on the same pending draft
neither reads status immediately nor posts another request.

The test advances Playwright’s clock instead of sleeping for minutes. It checks:

- After 46 seconds of stream silence there are no status reads. Reloading does
  not restart the five-minute idle window.
- Once the turn is idle for five minutes, one background read checks the trusted
  assistant action for the original request, actor, site and instance. A running
  row confirms `running`; no matching row means `unknown`, not failure. A receipt
  already stale on mount is eligible for a read without another five-minute wait.
- A different actor in the same tab cannot restore the request or read it when
  it becomes stale. Returning to the original actor restores the pending turn.
- If the first result is non-terminal, another five idle minutes allow one more
  read. A completed row settles the turn silently, stops the reads and removes
  its receipt. No user interaction or new execution is needed.

The component tests in
[`index.test.tsx`](../__tests__/components/simple-messages-view/index.test.tsx)
cover the visible behavior: a pending receipt alone shows no spinner, banner or
**Check status** button. A `continuing` stream hands off to the original running
turn. A confirmed interruption ends the activity indicator; its explanation
stays with the paused request in the timeline. The view does not add a retry
prompt or a blanket failure banner to a delivered plan question or conclusion.
Connection errors and the **Open conversation** link remain independent of that status.

If an initial submission is replayed and the API reports that it was already
paused, the authenticated client verifies the receipt against the original
action before linking the conversation. A missing, mismatched or inaccessible
receipt stays unconfirmed: no new conversation, second POST or inferred result.

Both browser tests are offline: no running app, credentials or model provider
are needed. The reload fixture substitutes auth, site and status storage; it
verifies client scoping and scheduling, not production RLS or worker execution.

**First send in ordinary workspace Help.** Opening the panel prepares an empty
Robots conversation (or checks the exact instance already bound to this frame).
The composer opens only after the instance is ready; this does not send a message
or start a model turn. The first question and follow-ups target that same ID.
Acceptance does not navigate or replace the composer. Replies arrive through
the normal instance timeline. A failed lookup is not permission to pick the
newest instance or submit the question again. The private Canvas path is separate.

## Queued commands

In an existing conversation a different command can be queued while the previous
turn is running or awaiting confirmation, even when its action is outside the
visible history. A manual new message may also enter the queue after a 409 with
a known assistant/plan busy code and explicit proof that execution never started.
Only a confirmed queue insert clears that draft. Never convert a retry, uncertain
result, capacity failure, connector, bound Canvas selection, mention or required
skill into a new background command.

The tab stores up to 32 unresolved queue UUIDs and draft fingerprints, not text.
After an ambiguous insert, a matching submission checks the original row under
the signed-in actor, site and instance, even if the conversation is now idle.
An absent row can only be inserted with the original UUID. A confirmed new send
uses a fresh UUID. Losing tab storage loses this local correlation. A claimed
command stays visible as **Confirming execution…** with its actions disabled;
the server must prove dispatch before removing it. The API queue reconciliation
migration and runtime must ship before enabling the updated web controls.

**Send now** checks current running actions, not just the first page of chat
history. An idle conversation needs no interruption. Interrupting a single direct
Ask requires confirmation of the exact action and a matching `user_log_id`; the
API remains responsible for ownership, checkpoint safety and atomic claim checks.
A changed or unsafe turn is not retried. **Check status** refreshes the queue and
conversation without sending, cancelling or inferring completion from elapsed time.

## Screen-hosted Robots (private turns)

The default **Robots** mode in the Canvas editor is the actual Robots app in its
ordinary Help presentation. Its first send and follow-ups use the lifecycle above.
Selecting an object activates **Canvas selection** when authorized, unless the user
has explicitly switched back to Robots. This private mode uses the native conversation
view with scoped turn data, without sharing the default conversation's instance or draft.
Resource-bound screen turns **do not use the shared instance log**. The host keeps its
URL and editor. Opening, resizing, selecting and collapsing do not submit a
request. **Send** freezes the selection and playhead before the save barrier,
then sends the object references against the acknowledged revision. Dismissing
the chip removes the selection and time, not the bound target. No shared file
uploads, model-authored links or manual context pickers are mounted in this pane.

### Where the private pane is available

All hosts need a current, verified actor/site scope, unrestricted location access
and both `aiWorkspace` and `robots` screen access. An artifact or iframe does not
host another pane. These controls are affordances, not authorization.

| Host | Additional gate |
| --- | --- |
| `/canvas` collection | `canvases` access and both Canvas `editor` and `assistant` flags. Does not pick a document implicitly. |
| `/canvas/[canvasId]` → **Canvas selection** | Same gates and a matching, readable active editor projection. Viewer-only heads and explicit `?version=N` pins are read-only. Ordinary **Robots** does not require this private grant or projection. |
| Content Creator card | Same Canvas gates, `contentCreator` access, matching actor/site and an enabled **full** editor on the bound node. The compact editor has no pane. |
| `/assets` | `assets` access and the independent workspace **`screen_assistant === true`**. Does **not** require the Canvas editor, `canvases` access or the Canvas assistant flag. Grid and list use the selected same-site asset; the agent picker has no pane. Asset turns are read-only. |

Turning off assistant access alone does not disable the host editor. The proxy
and orchestration service must check current access to the instance, node,
original host, resource and relevant source on each admission and status read.

### Quick start in screen Help

An empty assistant shows a centered, text-only **Quick actions / FAQ** selector
immediately above the composer. Each tab shows four centered shortcuts, one per row.
A guide opens above its shortcut without hiding the conversation. Selecting a
request fills an empty composer; it never replaces an existing draft or submits
it. Guide-only screens do not show the selector. After the first message, only the
**All guides** shortcut remains. The read-only Canvas demo can preview a request
but cannot dispatch it.

The help catalog follows the screen, including report and settings tabs, Content
Creator, and Workflows. The main Robots screen has guides but no second composer.
The general embed does not gain access to the current workflow, card, or
selection; existing private hosts retain their separate resource bindings.

In both kinds of Help, a short conversation sits just above the composer. A
long conversation scrolls inside the pane, not the host page. Scrolling up
pauses following; **Latest** returns to the newest message. The Canvas browser
regression (`node scripts/e2e/canvas-offline/run.cjs --offline --case=assistant-turn`)
checks a selection change while the first reply is pending and a long second
reply in the narrow overlay, using the real editor and a local response fixture.

The floating close control sits on the left. The right-hand **New instance**
control creates a pending instance without sending a message; switching to it
does not delete the previous instance. An unsent draft requires confirmation.
The demo control resets only its local preview. A Canvas card tied to an existing
node and instance does not expose a control that would break that binding.

### Lost response or reload

Before dispatch, the pane saves a bounded **reference**, not a request body, in
`sessionStorage`. It is keyed to actor/site/screen/resource, pin/read-only mode,
instance and node. It contains the original request UUID and expected resource
ID/revision for comparison. There is no prompt, answer, selection, playhead, HTML,
token or receipt in this journal. At most 32 pending references are retained for
24 hours in a tab. The pane refuses a new send if it cannot safely journal it;
it never evicts another unexpired reference to make room.

Collapse retains the in-memory draft and transcript. After unmount or reload,
reopen the **same binding** (in Assets, choose the same asset) and choose **Check
status**. This sends only `{screen_status:true, site_id, request_id, instance_id?,
instance_node_id?}` to the same-origin assistant proxy. A node needs both IDs;
the first non-node send can recover its server-generated instance. There is no
automatic resend, background execution, shared-history read or prompt replay.

| Observed response | What the pane does |
| --- | --- |
| Live `200`, `success:true`, `status:'completed'` | Shows the answer only if request, instance/node, screen and original resource/version match. Only a validated receipt produces a version link. |
| Status `200` with the same proof **and** `replayed:true` | Clears the pending reference and releases the composer. Q&A needs no write receipt. An old answer is neither required nor restored. A node-pane status link does not attach a card result or change its target. |
| Any `202`, even with an effect receipt | Does **not** report completion, apply the receipt or release the send lock. `failed_after_write` means review the saved Canvas; a write and a completed turn are different facts. |
| Stop, connection loss, missing/mismatched proof, or a status `403`/`404` | Remains unconfirmed. Denial removes local conversation text; a missing row is not evidence of no write. Only an explicit pre-admission rejection on the initial send can say that request was not started. |

**Limits:** These are explicit status checks, not private transcript history,
cross-turn model memory or token streaming. The standalone Robots SSE and
five-minute poller above remain separate. Clearing tab storage, expiration or
losing the tab can lose the locator, **not** reverse a write. Inspect the saved
resource before issuing another edit. No guarantee of cross-tab/device recovery
or cancellation of an already admitted effect is made.

**Offline evidence:** `npm test -- --runInBand __tests__/canvas/screen-assistant`
runs the [pane/transport tests](../__tests__/canvas/screen-assistant.test.tsx),
[fresh-module journal tests](../__tests__/canvas/screen-assistant-references.test.ts),
[host permission matrix](../__tests__/canvas/screen-assistant-hosts.test.tsx) and
[Chromium/WebKit reload test](../__tests__/canvas/screen-assistant-reload-browser.test.ts)
with the matching Playwright browsers installed. The latter destroys the document,
restores a first-send Assets reference from real tab storage, and checks the exact
two status-only POSTs (`202` running, then `200` completed without a receipt).
They exercise exact request bodies, completion and rejection proofs, focus and
layout, stale callbacks, storage failure, and route/permission changes. The
matrix uses the real workspace projection and mounted hosts with fixture data.
Browser requests are intercepted; this verifies client recovery, not deployed
authorization, model execution, or end-to-end production behavior.