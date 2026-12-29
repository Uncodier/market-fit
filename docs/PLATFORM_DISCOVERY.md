# Robots platform discovery

The web app owns launcher metadata, not tool permissions. [The exporter](../scripts/docs/platform-manifest.cjs) resolves each canonical launcher destination against Help and emits screen keys (including inherited blocks), groups, localized search aliases and public FAQ entries. No workspace records, environment files, credentials, URLs or tool implementations are inputs.

## Inspect a task offline

Install the committed dependencies in adjacent web and API checkouts. With Node 22, from the web root:

```sh
npm run platform:preview -- "How can I manage bookings?"
npm test -- --runInBand --runTestsByPath __tests__/tooling/platform-manifest.test.ts
```

Preview uses the API's bundled manifest, offline base catalog and a simulated member with no blocked screens. It blocks network access and never calls a tool or model. Use only synthetic objectives. It does not simulate a particular workspace, license, user, account, live resource binding or model decision. The [screen coverage audit](SCREEN_TOOL_COVERAGE.md) is a different projection for the Help UI.

## Refresh the web snapshot

```sh
npm run platform:manifest -- ../API/src/lib/tools/platform-manifest.json
npm run platform:manifest -- ../API/src/lib/tools/platform-manifest.json --check
```

The first command regenerates the API's bundled fallback in a paired checkout. The second compares byte for byte without writing. Without a target, `npm run --silent platform:manifest` prints JSON. The web workflow exports `makinari-platform-v1` on PRs, main/master pushes and manual runs. For separate checkouts, stage the artifact from a trusted release as `MAKINARI_PLATFORM_MANIFEST` (a local file path) in the API build environment. Publishing the artifact does **not** update an independently deployed API. No runtime request reaches the web repo. Tool discovery is derived separately from native registration, even when this snapshot lags.