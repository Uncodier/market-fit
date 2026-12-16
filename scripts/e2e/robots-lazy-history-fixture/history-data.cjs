// The browser only receives the selected projection, never this source dataset.
const siteId = '22222222-2222-4222-8222-222222222222'
const instanceId = '11111111-1111-4111-8111-111111111111'
const fileId = '33333333-3333-4333-8333-333333333333'
const scope = { site_id: siteId, instance_id: instanceId }
const at = index => new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString()
const id = index => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const receipt = { ...scope, created_at: at(1), file_id: fileId, name: 'saved-note.txt', version: 1, download_url: null,
  archive_url: `/api/robots/instance/${instanceId}/cloud-files/${fileId}?version=1&format=zip` }
const row = (n, log_type, message) => ({ ...scope, id: id(n), created_at: at(n), level: 'info', log_type, message,
  details_deferred: false, details: {}, user_id: null, trusted_user_action: false, parent_log_id: null, tool_name: null })
const tools = (start, count) => Array.from({ length: count }, (_, i) => ({ ...row(start + i, 'tool_result', ''),
  details_deferred: true, tool_name: 'web_search', details: { has_result: true } }))

const unrelated = tools(2, 86), selected = tools(90, 9)
const privateTool = { ...row(99, 'tool_result', 'tools: private_arguments=true, action=call, tool_origin=provider'),
  details_deferred: true, tool_name: 'tools', details: { action: 'call', tool_origin: 'provider', private_arguments: true, operation_outcome: 'passed' } }
const answer = 'The second run completed.'
function history(latestAnswer = answer) {
  // 100 ordered summaries across two turns, returned newest-first by PostgREST.
  return [row(1, 'user_action', 'Run the first search.'), ...unrelated, row(88, 'agent_action', 'The first run completed.'),
    row(89, 'user_action', 'Run the second search.'), ...selected, privateTool, row(100, 'agent_action', latestAnswer)].reverse()
}
function detail(tool, output) {
  return { ...scope, id: tool.id, tool_name: tool.tool_name, log_type: tool.log_type, message: '',
    details: {}, tool_args: { query: 'fixture search' }, tool_result: { output }, screenshot_base64: null }
}

module.exports = { answer, siteId, instanceId, history, detail, selected, receipt }