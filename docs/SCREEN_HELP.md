# Screen FAQs and suggested Asks

**FAQ explains the interface. Ask drafts a request for the assistant that will actually receive it.** Opening a guide or selecting a suggestion does not execute a tool. Demo conversations preview drafts; they do not send them.

The empty Help composer shows up to four entries in the active category. When there are more, **Show all** in the header opens the full list for that category (Quick actions or FAQ). After a turn, the compact widget has no inline entries and keeps access to the FAQ. Each suggestion declares every tool it needs: for example, hiding campaign lookup must not hide independent actions such as reviewing the content queue.

| Surface | What is available to the assistant |
| --- | --- |
| Ordinary workspace Help | A separate Robots conversation. Each ordinary Ask includes the public name of the screen it came from (for example **Canvas editor**, **Order detail**, or **Sales report**), not the record, account, table rows or filters. Ask for missing inputs before a targeted lookup. |
| Canvas library / standalone Robots | The ordinary `canvas` tool can find compositions in the actor's workspace. Name the target, or provide its link. A library has no selected layer. |
| Canvas editor | The same Robots conversation can receive a revision and selected object IDs when sending. The tool reads the saved source, not a screenshot. Only a checked receipt confirms an edit. |
| An asset’s own Ask action | `read_screen_context` returns the bound asset’s identity, name and file type. It does not supply the file bytes, its text, its pixels or a transcript. This is different from general Help on the Assets page. |
| Standalone Robots | The empty composer draws examples from the same reviewed ordinary tool catalog as workspace Help. The placeholder and buttons use the same visible actions. Connector-specific and other non-ordinary modes do not inherit these suggestions. |

On `/canvas/[canvasId]`, open **Help (?)** to talk to Robots. Selecting an object changes the context for the next send, not the instance or its conversation. The editor supplies only a small selector at send time, not source, transcript text or a media URL. The server checks the current actor, Canvas rights and revision before using it. A history view cannot become editable through chat. Outside the editor, use the same tool with an explicit target. Without Robots access, Help remains guide-only.

The host passes catalog keys through the iframe, not its URL or breadcrumb. The child resolves them back to a label. For example, the ordinary assistant request includes `host_screen: { "key": "canvasEditor", "title": "Canvas editor" }` inside its serialized `context`. A queued Ask keeps the label from submission. The orchestration API includes it as user-level reference data for the model, never as a tool grant, a system instruction, or a private `screen_context`. Unknown pages use **Workspace** rather than disclosing a URL. Roll out the API reader with or before the web sender; an older API can ignore this field.

## Remembering an embedded conversation

`EmbeddedRobotsApp` accepts an optional `conversationKey` for a stable resource ID. The Canvas editor passes the Canvas UUID, independent of revision, layer or playhead. The library uses the separate `collection` key. Reopening in the same browser profile reuses the last instance for that actor, workspace, host screen and resource. **New instance (+)** switches the association without deleting the previous conversation. Ordinary Help remains session-scoped.

At creation, the embedded Robots client inserts `remote_instances.metadata` with `origin: "embedded"`, `embedded: true` and `host_screen` (the resolved catalog key, e.g. `orders.detail`). The editor also sets `resource_type: "canvas"` and `resource_id` (Canvas UUID). The library sets `resource_type: "canvas_collection"` without a document ID. No host URL, selection, prompt or arbitrary browser key is copied. This is descriptive client attribution, not proof of access or a tool selector. Always check the current actor, site and resource permissions independently.

Reopening, reconnecting and sending later turns do not retag an instance. The original creation context can differ from the current message’s `host_screen`. Older instances may have no attribution; do not infer a document ID from the screen name. Standalone Robots creation is unchanged.

Pass only an opaque ID (1–128 letters, digits, underscores, colons or hyphens), never a title, URL or secret. The key stays on the same-origin frame, not its URL. Browser storage keeps conversation locators only, not messages, transcript text or permissions. Each reopen requires current access to the exact active instance. Missing access or a failed read does not create a replacement: retry or explicitly choose **New instance**. Clearing site data or changing browser profiles loses this preference.

## Reviewing changes

1. Resolve the canonical page, including its `tab`, `view`, mode, redirects or detail variant. Read the component that renders the control and its handler. Do not use a sidebar highlight or an implementation proposal as proof. Use the actual label and distinguish read-only, preview and confirmed-write states.
2. Update the FAQ and its source pointers under [`__tests__/components/navigation/faq-evidence`](../__tests__/components/navigation/faq-evidence/). These paths document the human review; the path test checks for missing implementations, not the meaning of the prose. Do not pad short guides.
3. For an ordinary Ask, verify **registration, operation, required inputs, output and access** in the API checkout, starting at `src/app/api/robots/instance/assistant/assistant-tools.ts` and `src/app/api/agents/tools/router/tool-screen-map.json`. Follow through to the individual tool handler. For a bound screen, start instead at `src/lib/canvas/assistant/{registry,session}.ts`. A REST endpoint, a tool name in a screen map, or a tool registered only for a different host is not sufficient.
4. Live workspace Help uses Workflow Automation’s `/api/workflows/mcp-catalog` via the shared `useMcpToolCatalog` hook. First it intersects `screenPolicy` with the actor’s Team permissions (all required screens, manager/owner restrictions). **Then** it matches `relevantScreens` to the current page’s key or parent. The API owns placement in `src/lib/tools/screen-relevance.ts`; do not add a second placement map here. For example, `catalog_commerce` helps identify a SKU in Inventory; it does not read the inventory ledger or acquire stock-adjustment rights. Selecting it drafts a discovery question. Optional task presets still require all their tools. A missing policy admits nothing; an old API with policy but no relevance retains its old placement; an explicit empty relevance list means no screen placement. The offline demo previews authored examples, not a real member’s catalog. Deploy the API and web changes for the new placement to take effect.
5. Run the screen guide, mode, catalog and UI regressions. With a local API checkout, also run the optional comparison against **its** router mapping:

   ```sh
   SCREEN_HELP_API_ROOT=../API npm test -- --runInBand \
     __tests__/components/navigation/{screen-faqs,screen-guide-evidence,workspace-tool-contract,bound-ask-actions,workspace-ask-mode}.test.ts \
     __tests__/components/navigation/workspace-assistant.test.tsx \
     __tests__/canvas/{screen-assistant-hosts,demo-editor}.test.tsx \
     __tests__/components/simple-messages-view/{embedded-conversation,index,plan-card-controls}.test.tsx
   ```

## Plan status is not permission to run

`start_plan`, `pause_plan` and `cancel_plan` are native controls for eligible standalone plans in the original ordinary interactive Ask. They are not general Help tools for controlling a plan opened in another Robot. An exact plan ID and an explicit request are needed. `busy` means **nothing changed**; the user should inspect status before considering another request. `start_requested` does not prove any step ran. The plan card does not infer a runnable action from a step counter or an `in_progress` label. See the API’s `plan-control-{tools,admission,store}.ts` and `__tests__/plan-control-tools.test.ts` beside the assistant route.