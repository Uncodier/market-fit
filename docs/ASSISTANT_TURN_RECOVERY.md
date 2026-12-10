# Assistant stream and turn recovery (offline)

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
**Check status** button. The usual **Thinking** indicator still follows the
active send or a confirmed running turn. Failure feedback and the **Open
conversation** link for a recovered instance remain available.

Both browser tests are offline: no running app, credentials or model provider
are needed. The reload fixture substitutes auth, site and status storage; it
verifies client scoping and scheduling, not production RLS or worker execution.