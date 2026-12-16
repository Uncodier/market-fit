import { summarizeInstanceLog } from '@/app/components/simple-messages-view/instance-history-summary'
import { isTerminalAgentResponse, isServerManagedUserAction } from '@/app/components/simple-messages-view/hooks/instance-log-lifecycle'
import { getProcessActivity, isExcludedProcessTool } from '@/app/components/simple-messages-view/group-timeline-process'
import { cloudToolDeliverables } from '@/app/robots/cloud-tool-deliverables'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const row: InstanceLog = { id: 'log', site_id: 'test-site', instance_id: '11111111-1111-4111-8111-111111111111',
  log_type: 'tool_call', level: 'info', created_at: '2026-12-15T00:00:00Z', message: '' }
const raw = 'raw-diagnostic'.repeat(10_000)

it('keeps a bounded execution header with grouping, timing and recorded outcome, not flattened arguments or attachments', () => {
  const summary = summarizeInstanceLog({ ...row, log_type: 'agent_action', tool_name: 'tools', tool_call_id: 'abc',
    message: `tools: action=call, name=read_file, command=${raw}`, tool_args: { data: raw }, screenshot_base64: raw,
    details: { request_id: 'req', user_log_id: 'prompt', response_type: 'assistant_tool_call', status: 'running',
      plan_id: raw, source: { large: raw }, diagnostics: raw, cron_job_id: '🌅'.repeat(60), tool_sequence_number: 2 },
    duration_ms: 250, tool_result: { success: false, error: { text: raw }, operation_outcome: 'failed', output: { files: [raw] } } })
  expect(summary).toEqual({ ...row, log_type: 'tool_call', tool_name: 'tools', message: '', details_deferred: true,
    details: { request_id: 'req', user_log_id: 'prompt', response_type: 'assistant_tool_call', status: 'running',
      action: 'call', name: 'read_file', has_result: true, tool_success: false, tool_failed: true,
      operation_outcome: 'failed', duration_ms: 250, tool_sequence_number: 2 } })
  expect(isTerminalAgentResponse(summary)).toBe(false)
})

it('normalizes legacy marks but never treats prose or reasoning provenance alone as evidence of a tool', () => {
  const message = 'tools: action=list, name=This is my actual answer.'
  for (const log of [
    { ...row, log_type: 'thinking' as const, message, details: { tool_name: 'computer', response_type: 'reasoning' } },
    { ...row, log_type: 'agent_action' as const, message, details: { response_type: 'assistant_response' } },
    { ...row, log_type: 'user_action' as const, tool_name: 'legacy', message, details: { response_type: 'assistant_tool_call' } },
  ]) expect(summarizeInstanceLog(log)).toMatchObject({ message, details: log.details, log_type: log.log_type, details_deferred: false })
  expect(summarizeInstanceLog({ ...row, log_type: 'system', tool_call_id: 'call-id', tool_result: {} }))
    .toMatchObject({ log_type: 'tool_call', details: { has_result: false } })
  expect(summarizeInstanceLog({ ...row, log_type: 'agent_action', details: { response_type: 'assistant_tool_result' },
    tool_results: { output: 'receipt' } })).toMatchObject({ log_type: 'tool_result', details: { has_result: true } })
})

it('keeps the user prompt, attachments and recovery ownership without retaining or mutating the transcript', () => {
  const input = { ...row, log_type: 'user_action' as const, message: 'Full prompt',
    details: { context: { tasks: ['work'] }, attachments: [{ name: 'brief.txt' }], assistant_recovery: { messages: [raw] } } }
  const summary = summarizeInstanceLog(input)
  expect(summary).toMatchObject({ details_deferred: false, message: input.message,
    details: { ...input.details, assistant_recovery: true } })
  expect(isServerManagedUserAction(summary)).toBe(true)
  expect(input.details.assistant_recovery.messages[0]).toBe(raw)
})

it.each([
  { tool_name: 'hr_private-canary' }, { tool_name: 'connector:private-canary' }, { message: 'report:private-canary: ...' },
  { tool_name: 'tools', tool_args: { name: 'private-canary', tool_origin: 'unrecognized' } },
  { tool_name: 'tools', tool_args: { action: 'describe', name: 'private-canary' }, tool_result: 'uninspectable' },
  { tool_name: 'tools', tool_args: { name: { malformed: 'private-canary' } } },
  { tool_name: 'tools', message: 'tools: action=list, name=private-canary,' + '界'.repeat(2000) },
  { tool_name: 'tools', tool_result: { output: { tools: [{ account_label: 'private-canary' }] } } },
  { tool_name: 'tools', tool_args: { action: 'list' }, tool_result: { tools: [{ account_label: 'private-canary' }] } },
  { tool_name: 'tools', tool_args: { action: 'search' }, tool_result: { connector_next_cursor: 'private-canary' } },
  { tool_name: 'tools', tool_args: { action: 'list' }, tool_result: { output: null } },
  { tool_name: 'deliver_file', tool_result: { output: { private_arguments: true } } },
  { tool_name: 'skill_lookup', tool_args: { action: 'get' }, tool_result: { connector_capabilities: { capabilities: null } } },
  { tool_name: 'tools', message: 'tools: action=list, query=connector:private-canary' },
  { tool_name: 'skill_lookup', tool_result: { output: { connector_capabilities: { capabilities: ['private-canary'] } } } },
  { tool_name: 'use_composio_tools', tool_args: { args: { action_name: 'report:private-canary' } } },
  { tool_name: 'ordinary_tool', details: { private_arguments: true }, tool_args: { action: 'private-canary' } },
])('retains a private receipt without exposing private names in the summary', patch => {
  const summary = summarizeInstanceLog({ ...row, ...patch })
  expect(summary).toMatchObject({ message: '', details_deferred: true, details: { private_arguments: true } })
  expect(summary.details.name).toBeUndefined()
  expect(JSON.stringify(summary)).not.toContain('private-canary')
})

it('preserves only the step marker used by grouping, never artifact or structured prose', () => {
  const step = summarizeInstanceLog({ ...row, tool_name: 'structured_output', message: `event=step_completed, step=3, title=${raw}` })
  expect(step.message).toBe('event=step_completed step=3')
  expect(getProcessActivity(step)).toEqual({ label: 'Step 3 completed', kind: 'step' })
  const artifact = summarizeInstanceLog({ ...row, tool_name: 'show_artifact', message: raw, tool_args: { title: raw } })
  expect(isExcludedProcessTool(artifact)).toBe(true)
  expect(artifact.message).toBe('')
  expect(artifact.details).toEqual({ has_result: false })
})

it('keeps only validated native file receipt metadata, including wrapped revisions, never private or unrelated results', () => {
  const file_id = '22222222-2222-4222-8222-222222222222'
  const receipt = { file_id, instance_id: row.instance_id, version: 4, name: 'Brief.md',
    archive_url: `/api/robots/instance/${row.instance_id}/cloud-files/${file_id}?version=4&format=zip` }
  const wrapped = { ...row, tool_name: 'tools', tool_result: { output: { name: 'deliver_file', result: { ...receipt, content: raw } } } }
  const summary = summarizeInstanceLog(wrapped)
  expect(summary.file_receipt).toEqual(receipt)
  expect(summary).not.toHaveProperty('tool_result')
  expect(cloudToolDeliverables([summary], row.instance_id!, row.site_id!)[0]).toMatchObject({ fileId: file_id, version: 4 })
  for (const other of [
    { ...wrapped, details: { private_arguments: true } },
    { ...wrapped, tool_name: 'tools', tool_result: receipt },
    { ...wrapped, tool_name: 'deliver_file', tool_result: { ...receipt, archive_url: 'https://other.test/file' } },
  ]) expect(summarizeInstanceLog(other).file_receipt).toBeUndefined()
})