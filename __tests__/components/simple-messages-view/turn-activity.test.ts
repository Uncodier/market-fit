import type { PendingTurn } from '@/app/components/simple-messages-view/hooks/pending-turn-storage'
import { getTurnActivity } from '@/app/components/simple-messages-view/hooks/turn-activity'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const turn: PendingTurn = { scope: 'view', siteId: 'site', instanceId: 'instance', actor: 'member', requestId: 'ask' }
const start = Date.parse('2026-10-01T12:00:00Z')
const iso = (offset: number) => new Date(start + offset).toISOString()

function row(id: string, log_type: InstanceLog['log_type'], ms: number, patch: Partial<InstanceLog> = {}): InstanceLog {
  return { id, log_type, created_at: iso(ms), site_id: turn.siteId, instance_id: turn.instanceId,
    user_id: turn.actor, level: 'info', message: id, ...patch }
}
const action = row('user', 'user_action', 0, { trusted_user_action: true,
  details: { request_id: turn.requestId, status: 'running', prompt_source: 'assistant_route' } })
const baseline = { status: 'running', at: start, log: action }
const stream = row('stream', 'agent_action', 10, { message: '', details: { streaming: true, response_type: 'assistant_step' } })

describe('getTurnActivity', () => {
  it('uses the original persisted action for status, not identical prompt text or a tool status', () => {
    expect(getTurnActivity([], turn)).toEqual({ at: 0 })
    const previous = { ...action, id: 'previous', created_at: iso(-10), details: { request_id: 'other', status: 'completed' } }
    expect(getTurnActivity([previous, stream], turn)).toEqual({ at: 0 })
    expect(getTurnActivity([previous, action], turn)).toEqual(baseline)
    const tool = row('tool', 'tool_call', 7, { details: { request_id: 'ask', status: 'failed' } })
    const completed = { ...action, details: { ...action.details, status: 'completed' } }
    expect(getTurnActivity([tool, completed], turn)).toEqual({ status: 'completed', at: start + 7, log: tool })
  })

  it.each([
    { site_id: 'another' }, { site_id: undefined }, { instance_id: 'another' }, { instance_id: undefined },
    { user_id: 'another' }, { user_id: null }, { user_id: undefined },
  ] satisfies Partial<InstanceLog>[])('checks scope %j even on request- or parent-linked rows', patch => {
    const wrongAction = { ...action, ...patch }
    const tagged = { ...stream, ...patch, details: { request_id: 'ask', streaming: true } }
    const linked = { ...stream, ...patch, parent_log_id: action.id }
    expect(getTurnActivity([wrongAction, tagged, linked], turn)).toEqual({ at: 0 })
    expect(getTurnActivity([action, tagged, linked, { ...stream, ...patch }], turn)).toEqual(baseline)
  })

  it('uses an unambiguous matching action to bind a first send, not a free-standing output', () => {
    const unbound = { ...turn, instanceId: undefined }
    const tagged = { ...stream, details: { request_id: 'ask', streaming: true } }
    const elsewhere = { ...tagged, instance_id: 'other-instance', id: 'other-stream', created_at: iso(15) }
    expect(getTurnActivity([tagged, elsewhere], unbound)).toEqual({ at: 0 })
    expect(getTurnActivity([action, tagged, elsewhere], unbound).log).toBe(tagged)
    expect(getTurnActivity([action, { ...action, id: 'other-user-log', instance_id: 'other-instance' }, tagged], unbound)).toEqual({ at: 0 })
    expect(getTurnActivity([action], { ...unbound, actor: undefined })).toEqual({ at: 0 })
  })

  it.each(['tool_call', 'tool_result', 'thinking', 'agent_action'] as const)('uses an exact request ID for %s even if the action paged out', type => {
    const tagged = row('tagged', type, 20, { details: { request_id: 'ask', status: 'completed' } })
    expect(getTurnActivity([tagged], turn)).toEqual({ at: start + 20, log: tagged })
  })

  it('accepts a tagged receipt for a missing parent, but not an explicit reference to a visible different turn', () => {
    const receipt = row('receipt', 'agent_action', 22, { parent_log_id: action.id, details: { request_id: 'ask', user_log_id: action.id } })
    expect(getTurnActivity([receipt], turn)).toEqual({ at: start + 22, log: receipt })
    const other = { ...action, details: { request_id: 'not-ask' } }
    expect(getTurnActivity([other, { ...receipt, parent_log_id: null }], turn)).toEqual({ at: 0 })
  })

  it('follows parent steps and tool calls in unsorted input without reading payloads', () => {
    const step = row('step', 'agent_action', 1, { message: 'Assistant step execution', details: { response_type: 'assistant_step' } })
    const call = row('call', 'tool_call', 2, { parent_log_id: step.id, tool_name: 'search' })
    const result = row('result', 'tool_result', 3, { parent_log_id: call.id })
    Object.defineProperty(result, 'tool_result', { enumerable: true, get() { throw new Error('Do not traverse the tool payload') } })
    expect(getTurnActivity([step, action], turn)).toEqual(baseline)
    expect(getTurnActivity([result, call, step, action], turn).log).toBe(result)
  })

  it.each([
    { parent_log_id: action.id }, { details: { user_log_id: action.id } },
    { details: { user_message_log_id: action.id } }, { details: { request_id: 'ask' } },
  ] satisfies Partial<InstanceLog>[])('retains explicit bindings %j after another turn has started', patch => {
    const next = { ...action, id: 'another-turn', created_at: iso(9), details: { request_id: 'next' } }
    const output = row('output', 'thinking', 10, patch)
    expect(getTurnActivity([output, next, action], turn)).toEqual({ status: 'running', at: start + 10, log: output })
  })

  it.each([
    { details: { request_id: 'elsewhere', user_log_id: action.id } },
    { parent_log_id: action.id, details: { request_id: 'elsewhere' } },
    { details: { request_id: 'ask', user_log_id: 'different' } },
    { details: { user_log_id: action.id, user_message_log_id: 'different' } },
    { parent_log_id: 'old-step', details: { streaming: true, request_id: 'ask' } },
    { parent_log_id: 'unknown', details: { streaming: true } },
  ] satisfies Partial<InstanceLog>[])('does not discard conflicting or unresolved evidence %j for a time match', patch => {
    const oldStep = row('old-step', 'agent_action', 1, { details: { request_id: 'different' } })
    expect(getTurnActivity([action, oldStep, { ...stream, ...patch }], turn)).toEqual(baseline)
  })

  it.each([
    ['agent_action', { response_type: 'assistant_step' }], ['agent_action', { response_type: 'assistant_response' }],
    ['agent_action', { streaming: true }], ['tool_call', { response_type: 'assistant_tool_call' }],
    ['tool_result', { response_type: 'assistant_tool_result' }], ['thinking', { response_type: 'reasoning' }],
    ['thinking', { response_type: 'reasoning_tokens_fallback' }], ['thinking', { streaming: true }],
  ] satisfies [InstanceLog['log_type'], Record<string, unknown>][])('accepts untagged interactive %s %j in the original turn window', (type, details) => {
    const output = row('output', type, 5, { details })
    const next = row('next', 'user_action', 6, { user_id: 'other-member', details: { request_id: 'next' } })
    const old = { ...output, id: 'old', created_at: iso(-1), details: { ...details, last_activity_at: iso(100) } }
    const atBoundary = { ...output, id: 'next-output', created_at: next.created_at }
    const later = { ...output, id: 'later', created_at: iso(10) }
    expect(getTurnActivity([next, later, old, output, atBoundary, action], turn)).toEqual({ status: 'running', at: start + 5, log: output })
  })

  it('does not claim an untagged stream for simultaneous user actions', () => {
    const concurrent = { ...action, id: 'another-user-action', details: { request_id: 'next' } }
    expect(getTurnActivity([stream, concurrent, action], turn)).toEqual(baseline)
  })

  it('ignores optimistic, temporary, queued and out-of-scope actions as turn boundaries', () => {
    const next = row('next', 'user_action', 3, { details: { request_id: 'other' } })
    const notNext = [{ ...next, id: 'optimistic-next' }, { ...next, id: 'temp-next' },
      { ...next, id: 'pending-123' }, { ...next, details: { temp_message: true } },
      { ...next, details: { status: 'queued' } }, { ...next, instance_id: 'another-instance' }, { ...next, site_id: 'other-site' }]
    expect(getTurnActivity([action, ...notNext, stream], turn).log).toBe(stream)
  })

  it.each([
    { id: 'optimistic-ask' }, { id: 'temp-ask' }, { trusted_user_action: false },
    { details: { ...action.details, optimistic: true } }, { details: { ...action.details, temp_message: true } },
    { details: { ...action.details, status: 'queued' } }, { details: { ...action.details, prompt_source: 'frontend' } },
  ] satisfies Partial<InstanceLog>[])('does not use %j as the durable action or fallback anchor', patch => {
    expect(getTurnActivity([{ ...action, ...patch }, stream], turn)).toEqual({ at: 0 })
  })

  it.each([
    { plan_id: 'plan' }, { step_id: 'step' }, { cron_id: 'schedule' }, { event: 'cron_infra_checkpoint' },
    { execution_mode: 'requirement', response_type: 'assistant_response', source: 'finish_task' },
    { response_type: 'assistant_response', event: 'credits_exhausted' }, { event_key: 'cloud-delivery:run' },
    { source: 'cron_infrastructure' }, { temp_message: true }, { optimistic: true },
  ])('excludes %j and its children, even with matching request and interactive metadata', details => {
    const invalid = { ...stream, details: { ...stream.details, ...details, request_id: 'ask', last_activity_at: iso(80) } }
    const child = row('child', 'tool_call', 30, { parent_log_id: invalid.id, details: { response_type: 'assistant_tool_call' } })
    expect(getTurnActivity([child, invalid, action], turn)).toEqual(baseline)
  })

  it('does not convert arbitrary instance events or even explicitly tagged diagnostics into progress', () => {
    const noise = (['system', 'infrastructure', 'performance', 'error'] as const)
      .map(type => row(type, type, 20, { details: { request_id: 'ask', last_activity_at: iso(50) } }))
    expect(getTurnActivity([action, ...noise, row('unrelated tool', 'tool_call', 30), row('unrelated text', 'agent_action', 40)], turn)).toEqual(baseline)
  })

  it('takes the latest persisted heartbeat without masking the newest row or using an invalid time', () => {
    const checkpoint = { ...action, details: { ...action.details, last_activity_at: iso(50) } }
    const update = { ...stream, details: { ...stream.details, last_activity_at: iso(60) } }
    expect(getTurnActivity([checkpoint, stream], turn)).toEqual({ at: start + 50, status: 'running', log: stream })
    expect(getTurnActivity([update, checkpoint], turn)).toEqual({ at: start + 60, status: 'running', log: update })
    for (const last_activity_at of [undefined, null, 'invalid', iso(-5)]) {
      expect(getTurnActivity([action, { ...stream, details: { ...stream.details, last_activity_at } }], turn).at).toBe(start + 10)
    }
    expect(getTurnActivity([{ ...action, created_at: 'invalid' }, stream], turn).at).toBe(0)
  })

  it('exposes edits at the same row ID and timestamp; replaying an identical polling snapshot is not progress', () => {
    const partial = { ...stream, message: 'Part A' }
    const edited = { ...partial, message: 'Part B' } // Same length; comparing just length would miss the edit.
    const repeated = { ...edited, details: { ...edited.details } }
    const snapshots = [partial, edited, repeated].map(output => getTurnActivity([output, action], turn))
    expect(snapshots.map(s => s.at)).toEqual([start + 10, start + 10, start + 10])
    expect(snapshots.map(s => s.log?.id)).toEqual([stream.id, stream.id, stream.id])
    expect(snapshots.map(s => s.log?.message)).toEqual(['Part A', 'Part B', 'Part B'])
    expect(snapshots[1].log).toBe(edited)
    expect(snapshots[2]).toEqual(snapshots[1])
  })
})