import { act, renderHook } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { createClient } from '@/lib/supabase/client'
import { RobotDashboardScopeContext } from '@/app/context/robot-dashboard-scope'
import { useInstanceLogs } from '@/app/components/simple-messages-view/hooks/useInstanceLogs'
import { fetchLiveInstanceLogs } from '@/app/components/simple-messages-view/hooks/fetch-live-instance-logs'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/components/simple-messages-view/hooks/fetch-live-instance-logs', () => ({ fetchLiveInstanceLogs: jest.fn() }))

const actor = { siteId: 'site', actorId: 'reader', revision: 1 }
const saved: InstanceLog = { id: 'answer', site_id: 'site', instance_id: 'instance', log_type: 'agent_action',
  level: 'info', message: 'Saved answer', created_at: '2026-12-14T00:00:00Z', details_deferred: false }
const raw = { ...saved, id: 'live-event', tool_name: 'read_file', details_deferred: undefined,
  message: 'read_file: arguments=hidden', tool_args: { body: 'hidden'.repeat(8000) },
  tool_result: { success: true, output: 'hidden'.repeat(8000) }, screenshot_base64: 'hidden'.repeat(8000),
  details: { response_type: 'assistant_tool_call', debug: 'hidden' }, created_at: '2026-12-15T00:00:00Z' }

type Payload = { eventType: 'INSERT' | 'UPDATE'; new: InstanceLog } | { eventType: 'DELETE'; old: Partial<InstanceLog> }

function setup(running = false) {
  let finishPage!: (result: { data: InstanceLog[]; status: number }) => void
  const firstPage = new Promise<{ data: InstanceLog[]; status: number }>(resolve => { finishPage = resolve })
  const query = { select: () => query, eq: () => query, or: () => query, order: () => query, abortSignal: () => query, limit: () => firstPage }
  let deliver!: (payload: Payload) => void
  const channel = { on: (_event: string, _filter: unknown, callback: typeof deliver) => { deliver = callback; return channel },
    subscribe: (callback: (status: string) => void) => callback('SUBSCRIBED') }
  const from = jest.fn(() => query)
  jest.mocked(createClient).mockReturnValue({ from, channel: () => channel, removeChannel: jest.fn() } as unknown as ReturnType<typeof createClient>)
  const cache = new Map()
  const history: Array<readonly InstanceLog[]> = []
  const onHistoryChange = (rows: readonly InstanceLog[]) => { history.push(rows) }
  const hook = renderHook(() => useInstanceLogs({ activeRobotInstance: { id: 'instance', site_id: 'site', status: running ? 'running' : 'completed' },
    currentSiteId: 'site', onHistoryChange }), { wrapper: ({ children }) => <SWRConfig value={{ provider: () => cache }}>
      <RobotDashboardScopeContext.Provider value={actor}>{children}</RobotDashboardScopeContext.Provider></SWRConfig> })
  return { hook, history, cache, from, emit: (payload: Payload) => act(async () => { deliver(payload) }),
    ready: () => act(async () => { finishPage({ data: [saved], status: 200 }) }) }
}

beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); jest.mocked(fetchLiveInstanceLogs).mockResolvedValue([]) })
afterEach(() => jest.useRealTimers())

it('excludes legacy cycle diagnostics from polls and realtime without hiding actionable errors', async () => {
  const stale = { ...saved, id: 'retry', log_type: 'error' as const, message: 'internal diagnostic',
    details: { execution_mode: 'requirement', event_key: 'cloud-cycle-error:run' } }
  jest.mocked(fetchLiveInstanceLogs).mockResolvedValue([stale])
  const { hook, cache, emit, ready } = setup(true)
  await ready()
  for (const prefix of ['cloud-cycle-error:', 'cycle-error:', 'admission-error:']) {
    await emit({ eventType: 'INSERT', new: { ...stale, details: { ...stale.details, event_key: `${prefix}run` } } })
  }
  expect(hook.result.current.logs).toEqual([saved])
  expect(JSON.stringify([...cache.values()])).not.toContain(stale.message)
  const action = { ...stale, message: 'Review needed', details: { execution_mode: 'requirement', event_key: 'migration-pending' } }
  await emit({ eventType: 'INSERT', new: action })
  expect(hook.result.current.logs.at(-1)?.message).toBe(action.message)
  await emit({ eventType: 'UPDATE', new: stale })
  expect(hook.result.current.logs).toEqual([saved])
})

it('buffers compact cold INSERTs and invalidates only the changed execution even when an UPDATE changes no visible header fields', async () => {
  const { hook, history, cache, from, emit, ready } = setup()
  await emit({ eventType: 'INSERT', new: raw })
  expect(hook.result.current.logs).toEqual([])
  await ready()
  const [answer, tool] = hook.result.current.logs
  expect(answer.message).toBe('Saved answer')
  expect(tool).toMatchObject({ id: raw.id, log_type: 'tool_call', details_deferred: true, message: '', details: { has_result: true, tool_success: true } })
  for (const site_id of ['other', undefined]) await emit({ eventType: 'UPDATE', new: { ...raw, site_id, log_type: 'tool_result' } })
  expect(hook.result.current.logs[1]).toBe(tool)

  for (const output of ['updated-hidden', 'updated-hidden-again']) {
    const before = hook.result.current.logs[1]
    await emit({ eventType: 'UPDATE', new: { ...raw, tool_result: { success: true, output } } })
    const after = hook.result.current.logs[1]
    expect(hook.result.current.logs[0]).toBe(answer)
    expect(after).not.toBe(before)
    expect(after.detail_revision).not.toBe(before.detail_revision)
  }
  await emit({ eventType: 'UPDATE', new: { ...raw, tool_name: 'connector:hidden-account', tool_result: { success: false } } })
  expect(hook.result.current.logs[1].details).toMatchObject({ private_arguments: true, tool_origin: 'provider', tool_failed: true })
  expect(JSON.stringify(history)).not.toContain('hidden')
  expect(JSON.stringify([...cache.values()])).not.toContain('hidden')
  expect(from.mock.calls).toEqual([['instance_log_history']])
  await emit({ eventType: 'DELETE', old: { id: raw.id } })
  expect(hook.result.current.logs).toEqual([saved])
})

it('projects poll rows before caching, keeps unchanged executions stable and lets the durable event supersede a provisional snapshot', async () => {
  const poll = jest.mocked(fetchLiveInstanceLogs)
  poll.mockResolvedValue([raw, { ...raw, id: 'bad', instance_id: 'other' }, { ...raw, id: 'bad', site_id: 'other' }])
  const { hook, history, cache, from, ready, emit } = setup(true)
  await ready()
  const pollTool = hook.result.current.logs[1]
  expect(hook.result.current.logs).toHaveLength(2)
  expect(pollTool).toMatchObject({ id: raw.id, message: '', details_deferred: true, details: { tool_success: true } })
  await act(async () => { await jest.advanceTimersByTimeAsync(1500) })
  expect(hook.result.current.logs[1]).toBe(pollTool)
  await emit({ eventType: 'INSERT', new: { ...raw, tool_result: { success: false } } })
  const durable = hook.result.current.logs[1]
  expect(durable.details.tool_failed).toBe(true)
  // A delayed poll cannot overwrite the header with prose for the same id.
  poll.mockResolvedValue([{ ...saved, id: raw.id, message: 'hidden old stream', details: { streaming: true } }])
  await act(async () => { await jest.advanceTimersByTimeAsync(1500) })
  expect(hook.result.current.logs[1]).toBe(durable)
  expect(JSON.stringify(history)).not.toContain('hidden')
  expect(JSON.stringify([...cache.values()])).not.toContain('hidden')
  expect(from.mock.calls).toEqual([['instance_log_history']])
})