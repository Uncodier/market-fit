# Offline Canvas component acceptance

From the repository root (Node 22 and installed npm dependencies):

```sh
node scripts/e2e/canvas-offline/run.cjs --offline
```

Use `--offline --chrome` to explicitly select an already installed Google Chrome instead of Playwright's Chromium. There is no browser download, Next.js build, dev server, database or target URL. Without `--offline`, the runner exits before doing any work. It is not discovered by Jest or the live Playwright suites.

To run just the desktop track scroll regression in Chromium and WebKit (Safari engine, not Safari.app):

```sh
node scripts/e2e/canvas-offline/run.cjs --offline --case=track-scroll
node scripts/e2e/canvas-offline/run.cjs --offline --webkit --case=track-scroll
```

For the selected-layer drag regression, use `--case=stage-drag` with the same two commands.
Use `--case=demo-stage` to drag the selected headline partly offstage and back in **Open studio week**, drop a bundled SVG, undo it, and verify the title's saved position after reloading the isolated demo.
Use `--case=insert-image-shape` to verify image validation, rendering and persistence, and edit a triangle's side count through the inspector in the isolated demo.
Use `--case=inspector` to check the alignment of the Background swatch, value, and corner radius, plus collapsible sections, opacity slider undo, color edits and the narrow dark-theme color sheet. Use `--case=overlays` for the narrow Canvas size, Master audio, and custom fragment forms. Run with `--webkit` to check the app's Safari CSS as well.

The runner loads React/React DOM's production browser code, the actual Canvas collection page and editor screen components, and one continuously mounted embedded `CanvasEditor`. It uses the app's Tailwind config, layout styles and editor CSS module, with system fonts instead of remote fonts. The synthetic host passes only normal editor props. Selection, draft, undo, autosave, HTTP transport, sandboxed iframe, timeline and pointer handlers are not mocked.

A fresh browser context per case uses a synthetic signed-in actor/selected site and a router limited to the fixture documents. Workspace screen/capability projection runs against local RPC response fixtures. Playwright fulfills or rejects **every** HTTP request; no server listens at the fixture origin. Workers are disallowed by document policy. One metadata row and one version-checked in-memory HTML document stand in for storage. No auth state, tokens, `.env` loading, disk-backed drafts or real APIs are needed. This is not acceptance of Next server routing, login, Content Creator graph integration, asset downloads, Supabase/RLS or production persistence.

- **Demo assistant:** the isolated demo editor opens beside the preview at 1440 × 900. Select Headline, verify the disabled composer, capture `canvas-demo-assistant.png` in the printed evidence directory, and dismiss. A pinned revision shows its own title, status and read-only label in the real breadcrumb slot and offers Edit latest. No assistant, Canvas API or workspace RPC requests are expected in this case.
- **Robots embed** (`--case=robots-embed`): with the private Canvas feature **off**, select a layer and open **Help (?)** in the topbar. There is no separate **Assistant** button. The ordinary `Robots conversation` iframe starts at the top of the pane; there is no mode switcher. Check its committed URL: `/robots?instance=new&artifact=true&help=true&helpScreen=canvasEditor`. Closing it returns focus to **Help**, leaving the editor URL and selection intact. The frame document is empty and script-free in this case.
- **Assistant turn** (`--case=assistant-turn`, also run with `--webkit`): with the private adapter and no object selected, ordinary **Robots** is the default. Selecting a layer enters private mode (`aria-pressed=true`) without sending. Turning **Canvas selection** off returns to the ordinary frame (`false`), even after selecting a different layer. Measure the transparent, borderless mode overlay, × and + on desktop and narrow layouts. The private history starts 64px below the pane top. Switch layers while a private reply is pending; verify row identity, follow-up context, and scrolling inside the narrow conversation. Screenshots show the private header at both widths.

  Only these two cases allow the editor's exact same-origin Robots frame navigation. For `assistant-turn` the intercepted frame mounts only the real `NewInstanceButton` with the Canvas route's containing block and control theme so its position and hit target can be measured across the frame boundary. It does **not** load the ordinary route, scroll area, conversation or backend, or create an instance. The private chat UI is real; its HTTP replies are fixtures and no model runs.
- **Collection:** open and cancel the real create form from the shell's primary action slot, expand desktop search, switch between cards and the metadata table, search and switch Active/Archived inside the mobile drawer, and open the page editor. Check the wide shelf/viewer/timeline arrangement, dark/light, narrow controls and drawer search-hint measurements. Use the real Canvas breadcrumb link with an unsaved source edit: cancel retains the draft; save and continue returns to the library after a single write.
- **Shared editor:** inline and inspector text edits across Edit mode/Done; same selection, undo and save queue; actual mouse move/SE resize in both modes. Measure the iframe at 600 × 210 for a 1200 × 420 composition. Check the projected layer *during* capture, committed inspector values after release, and a fresh HTTP reopen. This is 50% stage-to-screen, not necessarily 50% of Fit.
- **Track order:** drag a track header between nonadjacent rows, verify the insertion marker, undo/redo, save and reload. Moving a track must preserve its clip timing and keyframes.
- **Shelf** (`--case=shelf`): capture the media browser and visual block palette, add a title by keyboard, undo, then drag blocks onto the scaled viewer and onto the timeline. Check saved coordinates, clip start and reopen. Pass `--webkit` to exercise the Safari engine.
- **Stage drag:** at roughly 40% scale, drag a timeline-selected, partly offstage headline from behind a cover. Check every layer in the frame during and after the drag and undo once. Click and double-click at the same point select and edit the cover; clicking the SVG badge selects its child. A thin rule moves by its center without resizing. Dragging a rotated layer at a later playhead creates a position key there while preserving its base pose and earlier keys. Locked and Preview drags leave the frame and saved revision unchanged.
- **Track scroll:** four tracks fit; a 32-layer fixture keeps each row at least 40 CSS px tall. Real wheel input scrolls down, reverses, reaches the bottom and pushes against the boundary with room for the outer document to scroll. Animation-frame measurements check that the viewer, iframe, heading, ruler and ancestor scroll offsets stay fixed. Check full-duration clip alignment and drag to reorder tracks that began offscreen. The host loads the app's Safari class detection and leaves browser zoom enabled.
- **Timeline/display:** seek into an animated caption, verify its interpolated on-stage position, play/pause, step one frame, and seek back/out of range without a write. Exercise the collapsed shelf and check document/control widths on a 390 × 844 viewport.

Each run prints its private `/tmp/canvas-acceptance-*` directory and exits nonzero for a failed case or unexpected request/page error. `results.json` contains measurements and actual PNG paths, including a diagnostic capture on failure. Some screenshots capture an entire editor region taller than the viewport; viewport dimensions, not PNG height, define the responsive check. No pixel baselines or credential artifacts are written to the checkout.
