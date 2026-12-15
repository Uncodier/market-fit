# Canvas runtime@1

The saved document is UTF-8 HTML, not the editor index or the rendered tree.
`parseCanvasDocument` uses parse5 offsets (UTF-16 code units) in the exact input
string. A new source string needs a new index. Commits never serialize rendered
DOM. Transform helpers in `document.ts` accept a document and return a *new
source string*. The caller must still compare against the current draft before
committing that string. Never attach a managed stage as a side effect of opening.
`createCanvasStarter` mirrors the database's `starter@1`; writes using a
template send the template ID so the database expands it authoritatively.

## Display and isolation

`CanvasFrame` owns a disposable iframe. The only sandbox token is `allow-scripts`
for the pinned, nonce-bound display runtime. Both modes use a non-executing
parse and reconstruct a **positive subset** of visual tags, attributes,
simple CSS declarations/selectors and static SVG shapes. Arbitrary inline
scripts, URLs, embeds, navigation, authored animation programs, SVG filters,
forms, complex selectors and complex CSS are not supported in the frame.
Unrecognized source bytes remain available in Source, clone and history.
There is no external scripted preview service, public media fallback, DOM
access to the frame, HTTP endpoint for executable source, or write bridge.

The parent transfers a fresh port to the exact iframe WindowProxy and the
iframe checks the sending parent and frame token before binding once. Playback
and gestures send bounded display samples; Design may send index-only select
and text-edit *hints* that the host resolves against the matching draft. On
double-click, Design can temporarily edit a single plain-text slot on its
projected element so it keeps the original styling. The port returns only text;
the host commits it through the existing source-range patch and draft buffer.
Preview has no edit/selection listener. No command is accepted from a frame to persist,
fetch, dispatch tools or navigate. Remounting retires the port, pending media
reads and object URLs. No signed links, cookies, bearer credentials, storage
locations or service client are provided to the renderer.

In Design, drag the body of a selected, unlocked visual layer to move it, even
where it overlaps another layer or extends beyond the stage. A click without a
drag still picks the frontmost layer or nested element: the host sends normalized
click coordinates to the frame for the same hit test, without reading authored DOM.
Thin layers keep a move target between their resize handles. Dragging, resizing,
arrow-key nudging and the inspector's Transform fields edit the paused pose. At
clip start, each changed property updates its explicit zero key or its base value.
Later in the clip, editing an existing key is direct. When an edit needs a new
key, the editor asks whether to add it, apply the value to the whole clip or
cancel. Adding the key keeps the earlier curve (including easing) through the
previous millisecond; later keys stay in place. Applying to the whole clip
removes keys only for the changed properties. The inspector shows interpolated
values before entrance/exit effects; a gesture never bakes them into the
animation. Text, appearance and timing remain clip-wide edits.
The inspector can change the actual fill of recognized circle and polygon blocks
with a bounded edit to the SVG `fill` attribute. Recognized blocks select as one
layer; custom SVG still supports nested selection and preserves its artwork in Source.

## Private media and known limits

Only fixed, same-origin revision/asset GETs are used. A managed image or video
root can store `data-workspace-image="uuid:sha256"` or `data-workspace-video="uuid:sha256"`,
respectively. These are playback-only references, never attested pins. The host
requests `.../versions/:version/workspace-images/:assetId?digest=…` (or `workspace-videos`).
The server verifies the exact visible revision contains the audited marker, checks
current asset/Storage access, length, digest and format, then rechecks both the
revision and object generation before returning bytes. Images must decode as
bounded static PNG, JPEG or WebP. No marker grants access or starts analysis.
Existing attested asset pins use their original route. Client scope headers
can deny a stale tab, never authorize it. The frame receives bytes after a
streaming byte cap and a second type/signature check; it creates the local blob
URL or loads an authorized pinned WOFF/WOFF2 through the browser font sanitizer. SVG is
projected into a new inert SVG before transfer. Source URLs are never followed.
Unsaved/unpinned references and revoked, corrupt or unsupported media show a
placeholder; the client does not broaden access to find an alternative.

Timeline clips show a filmstrip of up to 16 samples based on their rendered
width. Samples reflect clip-local timing, keyframes and transitions with a
common framing so motion remains visible. Text, shapes, SVG and HTML use one
scriptless, network-disabled frame per clip. Images and videos use the same
revision-scoped media readers as the viewer; an offscreen, paused video decoder seeks by sample time
plus the clip's media offset. The demo reads only local assets, never a live
workspace reference or a local object substituted for one. Filmstrips do
not play, start analysis or request audio, fonts or arbitrary attachments.
Unavailable assets keep their type swatch; private blob URLs are released when
the timeline closes or its revision or access scope changes.

- Source: 256 KiB. Visual index: 12,000 elements, 512 layers, 256 keys/layer.
  Ambiguous/missing attributes, IDs, geometry, timings and rich text can
  require Source; they do not rewrite or invalidate the saved document.
- Up to 64 distinct media requests/32 MiB per projection, sequential and
  abortable. A/V is limited to 16 MiB/file, raster to 8 MiB (16 megapixels),
  font to 2 MiB (8 MiB declared expansion), SVG to 256 KiB. Unapproved formats
  stay as attachments; there is no rendering path for a PDF or arbitrary file.
- Scrubbing pauses and mutes the media at `clip-local time + media offset`.
  During play the decoder runs continuously; the frame realigns it on clip
  entry, composition loops or significant clock drift. A source shorter than
  its clip holds its last frame instead of restarting. If the browser blocks
  audible video in the opaque frame, it gets one muted play attempt; there is
  no autoplay permission override. Unsupported media stays unavailable.

Canvas settings edit the managed stage's `data-width` and `data-height` without
transforming layer geometry. The viewport crops from the document origin.
Optional `data-master-volume` (0–100) and `data-audio-fade-in-ms` /
`data-audio-fade-out-ms` set the playback gain of all admitted audio and video
tracks. Fades run against composition time and default to zero duration. The
host sends the bounded gain to the isolated player; no source URL is used.

## Private binding contract

`binding-manifest.ts` derives one `{id, kind, layer, a, b, o}` per bound layer
from the same non-executing source index used for visual edits. `a` and `b`
are the half-open stage interval; `o` is the original media offset. `data-locked`
locks the controls, not the asset; `data-hidden` does not remove a pin either.
An unowned or ambiguous marker cannot authorize a pin or frame read. Stylesheets
and ordinary layout CSS can disable geometry editing without changing which
indexed element owns a clip. They do not invalidate that binding.
The parser does not establish asset access or perform any network or media work.

Use `data-font-asset-id` on a `.cv-text` root; use `data-asset-id` on an image,
SVG, A/V or file layer root. A matching direct HTML `img` (image or pinned SVG),
`video` or `audio` child can also supply the ID when it is the sole child element.
A matching root and child resolve to one pin. File layers remain labels in the
frame. Only committed audio/video bindings are candidates for the analysis worker.
Never follow a `src`, `href`, `poster`, CSS URL or script to discover a binding.

Token locations must agree with the HTML5 tree, including inert template content.
Text resembling a marker is not an attribute. A discarded or unowned real marker,
conflicting IDs, or an ambiguous parse rejects the entire private binding set.
In addition to the source/index limits above, the parser bounds open-element depth,
attributes per tag, formatting-list growth and repair operations during parsing.
These limits never rewrite source or relax frame isolation.

The web and API copies of `binding-manifest.ts`, `html5-source.ts`, `source-index.ts`,
`declarations.ts`, `model-types.ts`, `media/binding-challenge.ts` and `binding-manifest.test.ts` must remain
byte-identical. Both hosts pin parse5 7.3.0: review its token/location interfaces
and run both contract suites before upgrading.

## Focused local verification

No running app, real environment files, network services or authenticated
browser state required. Uses installed Jest and Playwright browser binaries:

```sh
npm test -- --config jest.robot-runner.config.cjs --runInBand --testMatch '**/__tests__/canvas/{binding-manifest,binding-renderer,document-runtime,frame-assets,frame-browser,frame-playback-browser,workspace-image-frame-browser}.test.ts'
```

These are parser/transform, runtime, bounded transport, and real isolated
Chromium/WebKit frame tests, including decoded PNG pixels and contained layout,
and native presentation, scrub, source end and loop with a bundled portrait
H.264/AAC fixture. They do not prove a deployed pin endpoint, license
verification, decoder sandbox hardening, or end-to-end tenant authorization.