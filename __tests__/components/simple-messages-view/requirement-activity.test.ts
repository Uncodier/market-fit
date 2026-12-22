import { groupTimelineProcess, splitProcessAnswer } from '@/app/components/simple-messages-view/group-timeline-process'
import { summarizeInstanceLog } from '@/app/components/simple-messages-view/instance-history-summary'
import { isCurrentActivity } from '@/app/components/simple-messages-view/requirement-activity'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const session = '00000000-0000-4000-8000-000000000001'
const scope = { execution_mode: 'requirement', session_id: session, requirement_id: 'audit', execution_generation: 0 }
function row(id: string, seconds: number, kind: InstanceLog['log_type'], details: object, call?: string) {
  const timestamp = new Date(Date.UTC(2026, 11, 21, 20, 0, seconds)).toISOString()
  const data = summarizeInstanceLog({ id, created_at: timestamp, instance_id: 'robot', site_id: 'site',
    level: 'info', log_type: kind, message: id, details, tool_call_id: call })
  return { type: 'log', timestamp, data }
}

it('joins adjacent cycles, including older secondary logs, counting each operation once and excluding cron gaps', () => {
  const first = { ...scope, run_id: `agent-cron-${session}` }
  const second = { ...scope, run_id: `agent-cron-${session.slice(0,-1)}2` }
  const timeline = groupTimelineProcess([
    row('announced',0,'agent_action',{ ...first, tool_calls: [{ id: 'a' }] }),
    row('start',1,'tool_call',first,'a'), row('receipt',9,'tool_result',first,'a'),
    row('audit',10,'tool_call',{ ...first, execution_generation: undefined, response_type: 'assistant_tool_call' },'a'),
    row('next',120,'tool_call',second,'b'), row('end',147,'tool_result',second,'b'),
  ])
  expect(timeline).toHaveLength(1)
  const activity = timeline[0].data.requirementActivity
  expect(activity).toMatchObject({ steps: 2, elapsedMs: 37000, generation: 0, requirementId: 'audit' })
  expect(isCurrentActivity(activity, { id: 'audit', status: 'in-progress', execution_generation: 0 })).toBe(true)
  for (const change of [{ id: 'another' }, { execution_generation: 1 }, { status: 'blocked' }, { status: 'on-review' }, { execution_hold: {} }]) {
    expect(isCurrentActivity(activity, { id: 'audit', status: 'in-progress', execution_generation: 0, ...change })).toBe(false)
  }
})

it.each([{ requirement_id: 'other' }, { session_id: 'another' }, { execution_generation: 1 },
  { execution_generation: undefined }, { execution_mode: 'conversation' }, { execution_mode: 'node' }])(
  'does not combine unrelated or ambiguous activity %j', change => {
    const result = groupTimelineProcess([row('first',0,'agent_action',scope),row('other',1,'agent_action',{ ...scope,...change })])
    expect(result).toHaveLength(2)
  })

it('keeps Ask, notices, artifacts and each final reply in chronological order', () => {
  const reply = { ...scope, response_type: 'assistant_response', source: 'finish_task' }
  const result = groupTimelineProcess([
    row('first',0,'agent_action',scope), row('user',1,'user_action',{ request_id: 'ask' }),
    row('chat',2,'agent_action',{ request_id: 'ask', execution_mode: 'conversation', response_type: 'assistant_response' }),
    row('second',3,'agent_action',scope), row('delivery',4,'agent_action',{ ...scope, source: 'canvas_tool' }),
    row('third',5,'agent_action',scope), row('final',6,'agent_action',reply),
    row('fourth',7,'agent_action',scope), row('other-final',8,'agent_action',reply), row('problem',9,'error',scope),
  ])
  expect(result.map(item => item.type)).toEqual(['process_group','log','process_group','process_group','log','process_group','process_group','log'])
  expect(result[2].data.userAction.id).toBe('user')
  expect(result[2].data.requirementActivity).toBeUndefined()
  expect(result[3].data.userAction).toBeUndefined()
  expect(result[4].data.id).toBe('delivery')
  for (const index of [5,6]) {
    expect(splitProcessAnswer(result[index].data.entries.map((entry: { data: InstanceLog }) => entry.data)).answer?.id)
      .toBe(index === 5 ? 'final' : 'other-final')
  }
})

it('only projects bounded worker identity for deferred tool events', () => {
  const log = row('result',0,'tool_result',{ ...scope, run_id: 'bad', session_id: {}, execution_generation: -1 }, 'x'.repeat(201))
  expect(log.data.details).toEqual({ has_result: false, execution_mode: 'requirement', requirement_id: 'audit' })
  expect(log.data.message).toBe('')
})