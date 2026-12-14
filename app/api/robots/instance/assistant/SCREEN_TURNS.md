# Private screen turns

The browser uses the existing same-origin assistant POST, not the generic
workflow or instance log. Both the web proxy and the orchestration API require
the interactive user's verified identity and site, the host and Robots grants,
and current access to the bound instance and resource. Private replies are
request-local. Assets additionally requires `read_screen_assistant_features`;
it is independent of Canvas editor access and never receives a Canvas writer.

**Run vs. pane.** On an explicit Canvas card Run the proxy reads the persisted
node, compares its prompt and binding and sends its `node_run_updated_at` to
the private API. Ordinary embedded pane turns never carry that marker. The
API admission records the immutable request scope and that Run's database
clock. It returns success only after recording and observing durable completion.
The web proxy rechecks the original revision, receipt visibility and current
recipient before projecting text or attempting to attach a result.

**After a disconnect or reload:** the card keeps only a request reference and
expected resource IDs/version in tab storage keyed by actor/site/instance/node.
An explicit **Check run status** sends `screen_status:true` plus the original
`site_id`, `request_id`, `instance_id`, and `instance_node_id`, never the prior
prompt or selection. The web proxy forwards just those IDs to the private
`/screen/status` route without acquiring execution capacity or starting a turn.
`x-canvas-reconcile-card: 1` is a deny-only precondition for requesting card
reconciliation: the API must independently prove the original Run; pane status
reads do not attempt a node update. Non-node first sends may omit `instance_id`.

- `200`, `status:completed`, `success:true`: the returned screen/resource and
  request/instance/node IDs must match. Replay responses never contain prior
  answer text. No receipt means no saved Canvas result.
- `202`, `running`, `unknown`, `failed` or `failed_after_write`: an observed
  receipt can be an intermediate effect. Never mark a card completed, clear
  its uncertainty, or redispatch from this response, a timeout or an ACL error.
- Only a matching saved receipt and durable Run clock may attach an exact
  revision. Compare-and-set uses the current node type, parent/site, original
  clock, binding, prompt, result and status. A changed card is not overwritten.
  An already-completed card pointing at the exact receipt is observed without
  updating again. This is not a transaction across the agent and web responses.

Requires coordinated rollout of the private API, SQL admission/clock/permission
checks and web proxy. An absent API, permission or feature is not a fallback
to generic execution. Local tests do not prove deployment or provider behavior.