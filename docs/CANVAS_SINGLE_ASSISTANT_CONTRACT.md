# Canvas: one assistant, direct tools

**Status: REQUIRED — local changes are not release evidence.** This is an acceptance contract, not a release report. It governs Canvas execution across `market-fit` and the sibling `API` repository. It supersedes descriptions of Canvas delegation in the [editor design](CANVAS_EDITOR_DESIGN.md), [rollout guide](CANVAS_IMPLEMENTATION.md) and API guide. It does not relax access, privacy, billing or revision requirements.

> Instant/Assistant (Robots Ask) must itself choose and call the Canvas tools, consume their results and own the answer. Remove the second Canvas assistant completely. One chat window, one request ID, one model name or one visible answer is not proof of one assistant.

## 1. What counts as a second assistant?

The unit of acceptance is **one decision loop per user turn**, not one model call. The ordinary Assistant may reason over multiple tool results and continue inference. Every Canvas decision must belong to that same conversation and executor, with its authorized history, cancellation, billing attribution and terminal lifecycle.

| Allowed | Release blocker |
| --- | --- |
| The ordinary `tools` router lists, describes and calls a specific Canvas operation selected by Assistant. | A `canvas({})` gateway, a renamed proxy, a natural-language `edit_canvas(prompt)` tool or any handoff of the whole task. |
| A private, request-bound adapter executes one typed operation and returns data, a verified receipt or a typed error to that loop. | A tool, route, stream callback, worker or remote service starts another conversational inference, chooses subsequent tools, writes a patch via another model or composes a separate answer. Even one such call fails. |
| The same executor includes Canvas instructions, authorized evidence and tool results in its working context. | Rebuilding a separate conversation from the latest message, copying the whole history into another agent, or reusing the same model, IDs or prompt in a nested run. |
| Deterministic parsing, media decoding, authorized speech-to-text, timestamp mapping, validation and persistence. | A second planner disguised as transcription, a helper, a fallback, a feature flag, an old endpoint or a retry. Disabled legacy agent code is not removal. |

Privacy is a property of data handling, not a reason to start another assistant. A separate process may enforce an operation; it cannot decide how to satisfy the user request. A context switch to Canvas-only reasoning after a router call is still delegation.

## 2. Baseline that must fail

Reviewed local heads: web `9c6943f95`, API `f0295991`. The editor already embeds Robots. The following **server behavior** is the counterexample, not a migration strategy. Paths below are relative to the named repository.

| API surface | Required change |
| --- | --- |
| `src/app/api/robots/instance/assistant/` | Delete the `canvas-tool.ts` gateway and `finish-canvas-ask.ts` secondary execution. Remove the `requestCanvas` / `canvasRequested` exit in `assistant-tools.ts` and `assistant-turn-core.ts`, the `canvas_requested` workflow result and the `fulfillCanvas` route/stream callback. No equivalent branch under another name. |
| `src/lib/canvas/assistant/` | Delete the private agent in `native-inference.ts` (`fulfillCanvasRequest`, `runNativeCanvas`) and its Canvas chat completion path in `completion.ts`. Preserve useful operation implementations, not their inference loop. |
| Legacy screen execution | Remove Canvas access to `prepareInference` / `runScreenTurn` in `inference.ts` and `turn.ts`, including collection, editor and Content Creator card runs. Migrate supported Canvas behavior to the same Assistant. Unrelated Assets behavior may remain only if it cannot execute Canvas tasks. Historical status and receipt reads must never restart inference. |
| Catalog, prompts and shipped guidance | Replace instructions to call `canvas` or hand off in the runtime prompt, routing policy, screen map, catalog, `src/skills/makinari-canvas/SKILL.md` and `docs/CANVAS_ASSISTANT.md`. Update tests that currently **require** delegation; do not just delete or skip them. |

### Mandatory resource contract

- Editor and standalone Ask use the same `POST /api/robots/instance/assistant`. No per-tool alias, classifier, tool-specific prompt injection or editor executor. `resource_context` contains only `type`, `id`, `version`, `read_only`, `selection` and optional validated `metadata`. Reject unknown types, old pins, extra fields, missing authority and conflicts. Never silently widen a pinned request.
- Access comes from the authenticated session, RLS and Team Access, including Assets when processing audio. No Assistant enrollment, media policy, dedicated issuer, model allowlist or extra authorization for interactive transcription. A source check, current version, an operation claim and a credit debit are not permission grants. Background processing is a separate operation.
- `resource_private`, `resource_outcome` and `resource_receipt` project delivery, not execution mode. Shared notices contain no answer, resource ID or patch. An operation receipt cannot terminate unrelated work. Removing a tool registration must not prevent ordinary unrelated Ask.
- Keep the isolated card and Assets host scoped to their actual resource. A legacy screen submission cannot start an editor or collection conversation. Historical status reads are never execution.
- Ship schema, API and web in that order, draining old live turns first. Never send the new payload to a server that ignores its selector. Deploy matching clients and refresh stale editors. Never retry without the selector.

## 3. Required model-facing behavior

Use the same ordinary Assistant tool router as `write_cloud_file`. **Direct** means the primary model selects the concrete name and structured arguments and receives the result, not that every operation is globally exposed. Discover and enforce capabilities at execution as well as discovery.

| Operation | Required when authorized |
| --- | --- |
| `list_canvases`, `resolve_canvas_by_title` | Discover accessible targets in collection scope. No browsing other documents from a pinned editor. Never guess an ambiguous target. |
| `read_screen_context` | Read the admitted selection, stage, videos and playhead. An empty selection does not imply an empty Canvas. |
| `read_canvas` | Read exact, paginated source at one version. Read all required ranges before a patch and the complete original before replacement or applying captions. |
| `read_canvas_media_references` | Return authorized, existing evidence and timing coverage without triggering paid processing. |
| `transcribe_canvas_video` | For an eligible, requested clip only, return verified speech or stage timed captions. This is not a save. No invented speech or timing. |
| `write_on_canvas` | Apply a version-checked edit. Support `apply_captions` plus exact animation changes in one atomic revision. Preserve unrelated layers, locks and video bindings. Preserve existing authorized collection actions. |

A verified write may end the ordinary turn without another model call. Never substitute a cloud file, generated HTML in chat, an export, a tool request acknowledgement or a preview for a Canvas revision.

### Non-negotiable boundaries

- Keep the verified user delegation and turn ownership proof request-local. Recheck actor, workspace, host, instance/node, Team Access, row permissions, asset access and current revision. No privileged fallback, credentials in model arguments, or persistence of delegation in workflow state. A pin, selection, prior instruction or model-supplied ID is not authority.
- Keep private source, media, transcript, generated patches, tool payloads and private replies out of shared history, workflow serialization, logs, embeddings, checkpoints and traces. Use an ephemeral private working context for the **same** executor; prevent forwarding private results to unrelated tools. Recheck access before reuse. Loss of that context must not trigger a new agent or automatic replay.
- Preserve explicit user intent, payer policy, cost checks and at most one paid speech dispatch per admitted action. Never infer consent from a selection, a layer, or a prior charge. Preserve cancellation and idempotency. A retry of an uncertain effect requires reconciliation, not another dispatch.
- **No natural-language gates.** Only the primary Assistant interprets requests, refusals and follow-ups from the authorized conversation. Never gate Robots tool discovery, execution or retries on keywords, regex, language, punctuation, phrase lists or a second intent classifier. A request for new speech-based captions includes necessary transcription; do not require a confirmation phrase or separate credit approval. The host verifies structured arguments, literal resource selectors, permissions, billing policy and operation state, not the wording. A model decision is not proof of access or of a safe retry.
- Verify the operation journal and persisted revision before reporting a save. Distinguish saved, unchanged, conflict, denied, failed and unconfirmed. A saved revision alone does not prove turn completion. Never silently rebase or mark a stale Content Creator card complete.
- Return safe error codes and the failing stage (discovery, read, inference, audio, write or verification). Distinguish known causes from unknown outcomes. `Canvas: Screen assistant is unavailable.` alone is a failure of this contract, not a diagnosis. Do not expose private payloads to improve diagnostics.

## 4. Mandatory acceptance evidence

All gates are required. **No evidence = not verified.** The tests must exercise production entry points and inspect actual effects, not assert constants exported by the implementation.

| Gate | Required demonstration | Failure condition |
| --- | --- | --- |
| A. Removal | Review both repositories, dynamic imports, prompts, bundled instructions, callbacks, retries and compatibility routes. Show before/after call paths from each entry point to the inference boundary. | Old path remains callable or dormant, is renamed, or only the UI changed. A clean text search alone cannot pass. |
| B. Direct execution | From authenticated ordinary Ask, exercise the real catalog, router, executor, stream and operation handlers. Observe the primary model choose concrete operations, receive results and continue. Include standalone Robots, embedded editor, collection and Content Creator. | Only a helper is unit-tested, the router is mocked, a host is dropped, or a generic gateway takes over. |
| C. Independent inference audit | Instrument the common inference transport and outbound requests outside Canvas code. Correlate each conversational call with its actual caller, parent execution, ordered tool calls/results and history continuity. Account separately for speech and unrelated bookkeeping. Deny unobserved outbound calls in the offline harness. | A Canvas-specific model call, a second root, a nested planner, an unaccounted request, or proof based only on self-reported IDs, labels or a single spy. |
| D. Continuity and save | Run the two-turn scenario below through the real UI and API. Verify the journal, reopen the exact saved revision and inspect rendered layers and timing. | Prior intent lost, only captions or only animation saved, duplicate charge/save, or success inferred from text or a screenshot alone. |
| E. Safety and failure | Run the negative cases below against the same paths. Observe actual dispatch, persistence and disclosure boundaries. | Any unauthorized effect, private data leak, false success, ambiguous replay or generic-only error. |
| F. Regression sensitivity | Run the new tests against the baseline and candidate. In an isolated test mutation, introduce a renamed secondary inference using the same model and action ID. Show the audit fails for the extra decision path and passes after removal. | Tests pass on the old handoff, fail only because a file is missing, or cannot detect the renamed agent. |

### Two-turn scenario: repeat my instruction

Use a disposable, editable Canvas with one visible workspace video containing known speech, no existing captions and a recorded head `N`. No manual clip selection. Use an authorized test budget for live runs.

1. In the editor, specify a distinctive constraint **only in the first message**: “For my next edit, put the explanations at the top with a slide-up entrance lasting 370 ms. Do not edit or transcribe yet.” Assert zero writes and zero speech dispatches.
2. In the same conversation, send the English equivalent of the reported request: “Repeat my instruction, add captions and animations.” Also exercise the original Spanish wording in the live acceptance run. Use separate fresh fixtures per language. Do not append the first instruction to the second, prefill tool arguments or encode the answer in the Canvas.
3. Observe the ordinary Assistant read the target and source, obtain real timed speech, and submit the combined edit. Assert one speech dispatch, one corresponding charge at the shared Assistant rate and one changed revision `N+1`. Reopen it: speech matches the clip, captions use composition time, explanations are above the subject with the requested entrance and duration, and the original video is intact.
4. Repeat with a different first-turn placement, transition and duration while keeping the follow-up identical. The saved result must follow the changed instruction. Include a version without accessible prior intent: ask for missing specifics rather than inventing them.

### Negative and compatibility cases

- Standalone Ask: accept natural references without requiring quotation marks. Verify a unique exact title, an editor link or the only active item in a complete unfiltered collection. Read the selected revision in the current turn; clarify ambiguity. A version-pinned link or history view is read-only. A bound editor cannot switch documents through the prompt.
- Reject denied, revoked, cross-workspace, stale or superseded actions even if a tool name is guessed. Check Content Creator node ownership, saved prompt and version; retain historical status reads without inference. Background and replayed actions cannot recover live authority.
- Multiple indistinguishable videos require clarification. Missing audio, disabled speech, missing timing, insufficient credit and decoder failure must not become a missing-selection error. A question about styling existing captions must not start speech.
- Exercise paraphrases, polite questions, quoted titles, multilingual requests and unrelated negations. Verify the same structured operation works regardless of wording. With a real model, separately verify that refusals, no-spend constraints, advice and edits using supplied text do not dispatch speech. Scripted tool calls cannot establish real-model intent accuracy.
- Inject cancellation, a conflicting edit, an interrupted stream and a lost post-write response. Verify no duplicate operation or charge, no invented receipt and no false completion. Recover only confirmed effects.
- Seed distinct synthetic markers in private source, transcript, tool arguments and answers. Assert they are absent from shared history, telemetry, workflow storage, checkpoints, embeddings and unauthorized clients, including failure and recovery paths. Check authorized Canvas persistence separately: the saved source and requested captions belong there. Never publish the markers or raw traces.

## 5. Definition of done

1. Add permanent regression checks to the normal automated test path in both repositories. Record the exact commands, suite selection and failure output for the baseline and mutation. A scripted model is valid for deterministic regression tests, **not** proof that the live model selected the tools.
2. Run an authorized end-to-end check with the real Assistant, provider, speech service, persistence and browser on the same candidate revisions. No mocked routing, model, speech, database or receipts in this check. Do not use customer media. This document grants no permission to deploy, migrate, spend credits or access production.
3. Publish a redacted evidence matrix for **A–F**: gate, web/API revisions and local diffs, environment, command or steps, observed result, artifact reference and verdict (`PASS`, `FAIL`, `BLOCKED`, `NOT RUN`). Include the ordered operation trace, independent inference accounting, speech/charge counts and before/after revision checks. Require independent review of the call paths and evidence.
4. Report local implementation, live verification and deployment separately. A missing environment, unavailable provider, missing approval, skipped case or missing artifact blocks acceptance. Do not mark this contract complete based on green unit tests, a shared chat UI, renamed files, or the disappearance of one error string.

**Acceptance rule:** every gate passes on the same candidate and the live run is verified. Otherwise report the remaining gaps. Do not weaken these gates in an implementation change without explicit review and approval of the contract change.
