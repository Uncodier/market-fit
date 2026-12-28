import { act, renderHook } from '@testing-library/react'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'
import { useTurnLogRecovery } from '@/app/components/simple-messages-view/hooks/use-turn-log-recovery'
import { useTurnStatus } from '@/app/components/simple-messages-view/hooks/use-turn-status'
import { turnScope } from '@/app/components/simple-messages-view/hooks/pending-turn-storage'

const read = jest.fn()
const reload = jest.fn().mockResolvedValue(undefined)
const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(), maybeSingle: read }
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => query,
  auth: { getSession: async () => ({ data: { session: { user: { id: 'actor' } } } }) } }) }))
const start = Date.parse('2026-12-09T10:00:00Z')
const user: InstanceLog = { id: 'action', log_type: 'user_action', level: 'info', message: 'Edit the document', site_id: 'site', instance_id: 'instance', user_id: 'actor',
  trusted_user_action: true, created_at: new Date(start).toISOString(), details: { status: 'running', request_id: 'request', prompt_source: 'assistant_route' } }
const tick = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })
function useConversation(logs: InstanceLog[]) {
  const turn = useTurnStatus(turnScope('actor', 'site', 'instance'), 'actor', 'site', 'instance')
  useTurnLogRecovery(logs, turn, 'actor', 'site', 'instance', reload)
  return turn.check
}

beforeEach(() => { jest.useFakeTimers({ now: start }); sessionStorage.clear(); jest.clearAllMocks(); read.mockReset() })
afterEach(() => jest.useRealTimers())

it.each([true, false])('reschedules for an updated tool receipt (deferred=%s) and streamed text edits, not duplicate snapshots', async deferred => {
  read.mockResolvedValue({ data: { status: 'completed', instance_id: 'instance' } })
  const { result, rerender } = renderHook(useConversation, { initialProps: [user] })
  expect(result.current?.phase).toBe('running')
  await tick(240_000)
  const tool: InstanceLog = { ...user, id: 'tool', log_type: 'tool_call', message: 'write_cloud_file', created_at: new Date().toISOString(),
    details_deferred: deferred, details: { request_id: 'request', response_type: 'assistant_tool_call', ...(deferred && { has_result: false }) } }
  rerender([user, tool])
  await tick(240_000)
  const receipt = deferred ? { ...tool, details: { ...tool.details, tool_success: true, has_result: true } } : { ...tool, tool_result: { success: true } }
  rerender([user, receipt])
  await tick(240_000)
  const answer: InstanceLog = { ...tool, id: 'answer', log_type: 'agent_action', message: 'Working', created_at: new Date().toISOString(),
    details: { request_id: 'request', response_type: 'assistant_step', streaming: true } }
  rerender([user, receipt, answer])
  await tick(240_000)
  const moreText = { ...answer, message: 'Working on the document' }
  rerender([user, receipt, moreText])
  await tick(299_999)
  rerender([user, receipt, { ...moreText }])
  expect(read).not.toHaveBeenCalled()
  await tick(1)
  expect(result.current?.phase).toBe('completed')
  expect(reload).toHaveBeenCalledTimes(1)
  await tick(600_000)
  expect(read).toHaveBeenCalledTimes(1)
})

it.each(['completed', 'failed', 'paused', 'cancelled', 'stopped'])('honors a persisted %s without making any status read', async status => {
  const { result, rerender } = renderHook(useConversation, { initialProps: [user] })
  await tick(299_999)
  rerender([{ ...user, details: { ...user.details, status } }])
  expect(result.current?.phase).toBe(status)
  await tick(600_000)
  expect(read).not.toHaveBeenCalled()
})

it.each(['completed', 'running', 'other action'])('verifies the exact stale action after stream completion: %s', async status => {
  const confirm = jest.fn()
  read.mockResolvedValue({ data: { id: status === 'other action' ? 'another' : 'action', instance_id: 'instance',
    status: status === 'running' ? 'running' : 'completed' } })
  const { result, rerender } = renderHook((logs: InstanceLog[]) => {
    const turn = useTurnStatus(turnScope('actor', 'site', 'instance'), 'actor', 'site', 'instance')
    useTurnLogRecovery(logs, turn, 'actor', 'site', 'instance', reload, confirm)
    return turn
  }, { initialProps: [user] })
  await act(async () => result.current.finishStream(result.current.check!.turn))
  rerender([{ ...user }])
  expect(result.current.check?.phase).toBe('completed')
  expect(reload).not.toHaveBeenCalled()
  expect(read).toHaveBeenCalledTimes(1)
  expect(query.eq).toHaveBeenCalledWith('id', 'action')
  if (status === 'completed') expect(confirm).toHaveBeenCalledWith('action', 'request')
  else {
    expect(confirm).not.toHaveBeenCalled()
    read.mockResolvedValue({ data: { id: 'action', instance_id: 'instance', status: 'completed' } })
    await tick(5000)
    expect(confirm).toHaveBeenCalledWith('action', 'request')
    await tick(300_000)
    expect(read).toHaveBeenCalledTimes(2)
  }
})

it('refreshes the timeline once when a paused stream arrives but the Realtime notice is missing', async () => {
  const { result, rerender } = renderHook((logs: InstanceLog[]) => {
    const turn = useTurnStatus(turnScope('actor', 'site', 'instance'), 'actor', 'site', 'instance')
    useTurnLogRecovery(logs, turn, 'actor', 'site', 'instance', reload)
    return turn
  }, { initialProps: [user] })
  act(() => result.current.observe('request', Date.now(), 'paused'))
  expect(result.current.check?.phase).toBe('paused')
  expect(reload).toHaveBeenCalledTimes(1)
  rerender([{ ...user, details: { ...user.details, status: 'paused' } }])
  await tick(600_000)
  expect(reload).toHaveBeenCalledTimes(1)
  expect(read).not.toHaveBeenCalled()
})

it('does not start status lookups for another actor, untrusted logs or a queued message', async () => {
  const { rerender } = renderHook(useConversation, { initialProps: [{ ...user, user_id: 'another' }] as InstanceLog[] })
  await tick(300_000)
  rerender([{ ...user, trusted_user_action: false }])
  await tick(300_000)
  rerender([{ ...user, details: { ...user.details, status: 'queued' } }])
  await tick(300_000)
  expect(read).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})