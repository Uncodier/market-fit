import { act, cleanup, render, screen } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { RobotDashboardScopeContext } from '@/app/context/robot-dashboard-scope'
import { SWRProvider } from '@/app/providers/swr-provider'
import { useInstanceLogs } from '@/app/components/simple-messages-view/hooks/useInstanceLogs'
import { subscribeInstanceLogsRealtime } from '@/app/components/simple-messages-view/hooks/subscribeInstanceLogsRealtime'
import { useCloudToolDeliverables } from '@/app/robots/use-cloud-tool-deliverables'
import { createClient } from '@/lib/supabase/client'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/robots/fetch-cloud-tool-deliverables', () => ({ fetchCloudToolDeliverables: async () => [] }))
jest.mock('@/app/components/simple-messages-view/hooks/subscribeInstanceLogsRealtime', () => ({
  subscribeInstanceLogsRealtime: jest.fn(() => () => {}),
}))
jest.mock('@/app/components/simple-messages-view/hooks/use-live-instance-logs', () => ({ useLiveInstanceLogs: () => {} }))

const saved: InstanceLog = { id: 'saved', site_id: 'site', instance_id: 'first', log_type: 'agent_action',
  level: 'info', created_at: '2026-12-01T12:00:00Z', message: 'Persisted reply' }
type Result = { data?: InstanceLog[]; error?: { code: string }; status: number }

function setup() {
  const reads: { finish: (result: Result) => void; signal?: AbortSignal }[] = []
  const from = jest.fn(() => {
    let signal: AbortSignal | undefined
    const query = {
      select: () => query, eq: () => query, or: () => query, order: () => query,
      abortSignal: (value: AbortSignal) => { signal = value; return query },
      limit: () => new Promise<Result>(finish => reads.push({ finish, signal })),
    }
    return query
  })
  jest.mocked(createClient).mockReturnValue({ from } as unknown as ReturnType<typeof createClient>)
  const cache = new Map()
  const config = { provider: () => cache, shouldRetryOnError: false, revalidateOnReconnect: false }
  function Chat({ id }: { id: string }) {
    const history = useInstanceLogs({ activeRobotInstance: { id, site_id: 'site' }, currentSiteId: 'site' })
    return <><output>{history.historyFailure || (history.isLoadingLogs ? 'Loading' : history.logs.map(l => l.message).join(',') || 'Empty')}</output>
      <button onClick={() => void history.loadInstanceLogs()}>Read again</button></>
  }
  function Workspace({ chat, id }: { chat: boolean; id: string }) {
    useCloudToolDeliverables(id, 'site')
    return chat ? <Chat id={id} /> : null
  }
  const tree = (chat: boolean, id = 'first', actorId = 'viewer', revision = 1) => <SWRProvider>
    <SWRConfig value={config}><RobotDashboardScopeContext.Provider value={{ siteId: 'site', actorId, revision }}>
      <Workspace chat={chat} id={id} />
    </RobotDashboardScopeContext.Provider></SWRConfig>
  </SWRProvider>
  const view = render(tree(false))
  expect(reads).toHaveLength(0)
  view.rerender(tree(true))
  const appendLive = () => {
    const subscription = jest.mocked(subscribeInstanceLogsRealtime).mock.calls.at(-1)![0]
    act(() => subscription.setLogs(rows => [...rows, { ...saved, id: 'live', message: 'Live reply' }]))
  }
  return { reads, appendLive, switchTo: (id: string, actor?: string, revision?: number) => view.rerender(tree(true, id, actor, revision)) }
}

afterEach(() => { cleanup(); jest.useRealTimers() })

it('retries a database statement timeout once without a click, inside the original read budget', async () => {
  jest.useFakeTimers()
  const { reads } = setup()
  await act(async () => reads[0].finish({ error: { code: '57014' }, status: 500 }))
  expect(screen.getByText('Loading')).toBeVisible()
  await act(async () => { await jest.advanceTimersByTimeAsync(400) })
  expect(reads).toHaveLength(2)
  await act(async () => reads[1].finish({ data: [saved], status: 200 }))
  expect(screen.getByText(saved.message)).toBeVisible()
})

it('does not start a second statement after the full database timeout', async () => {
  jest.useFakeTimers()
  const { reads } = setup()
  await act(async () => { await jest.advanceTimersByTimeAsync(8000) })
  await act(async () => reads[0].finish({ error: { code: '57014' }, status: 500 }))
  await act(async () => { await jest.advanceTimersByTimeAsync(16000) })
  expect(reads).toHaveLength(1)
  expect(screen.getByText('timeout')).toBeVisible()
  act(() => screen.getByText('Read again').click())
  await act(async () => reads[1].finish({ data: [saved], status: 200 }))
  expect(screen.getByText(saved.message)).toBeVisible()
})

it('offers a manual retry rather than looping after two database timeouts', async () => {
  jest.useFakeTimers()
  const { reads } = setup()
  const timeout = { error: { code: '57014' }, status: 500 }
  await act(async () => reads[0].finish(timeout))
  await act(async () => { await jest.advanceTimersByTimeAsync(400) })
  await act(async () => reads[1].finish(timeout))
  await act(async () => { await jest.advanceTimersByTimeAsync(20_000) })
  expect(screen.getByText('timeout')).toBeVisible()
  expect(reads).toHaveLength(2)
  act(() => screen.getByText('Read again').click())
  await act(async () => reads[2].finish({ data: [saved], status: 200 }))
  expect(screen.getByText(saved.message)).toBeVisible()
})

it.each([['another-viewer', 1], ['viewer', 2]] as const)('does not carry history across access scope %s:%i', async (actor, revision) => {
  const { reads, switchTo } = setup()
  await act(async () => reads[0].finish({ data: [saved], status: 200 }))
  switchTo('first', actor, revision)
  expect(screen.queryByText(saved.message)).toBeNull()
  expect(reads).toHaveLength(2)
  await act(async () => reads[1].finish({ data: [], status: 200 }))
  expect(screen.getByText('Empty')).toBeVisible()
})

it('publishes a successful cold history when Files mounted before the chat, and refresh still works', async () => {
  const { reads } = setup()
  expect(screen.getByText('Loading')).toBeVisible()
  expect(reads).toHaveLength(1)
  await act(async () => reads[0].finish({ data: [saved], status: 200 }))
  expect(screen.getByText(saved.message)).toBeVisible()
  act(() => screen.getByText('Read again').click())
  expect(reads).toHaveLength(2)
  expect(screen.getByText(saved.message)).toBeVisible()
  await act(async () => reads[1].finish({ data: [{ ...saved, message: 'Updated reply' }], status: 200 }))
  expect(screen.getByText('Updated reply')).toBeVisible()
})

it('bounds a stalled read and ignores its late response after a successful retry', async () => {
  jest.useFakeTimers()
  const { reads } = setup()
  await act(async () => { await jest.advanceTimersByTimeAsync(15_000) })
  expect(screen.getByText('timeout')).toBeVisible()
  expect(reads[0].signal?.aborted).toBe(true)
  act(() => screen.getByText('Read again').click())
  expect(reads).toHaveLength(2)
  await act(async () => reads[1].finish({ data: [saved], status: 200 }))
  await act(async () => reads[0].finish({ data: [], status: 200 }))
  expect(screen.getByText(saved.message)).toBeVisible()
})

it('distinguishes an empty result from denial and does not read samples from other conversations', async () => {
  const { reads, switchTo } = setup()
  await act(async () => reads[0].finish({ data: [], status: 200 }))
  expect(screen.getByText('Empty')).toBeVisible()
  expect(reads).toHaveLength(1)
  switchTo('restricted')
  await act(async () => reads[1].finish({ error: { code: '42501' }, status: 403 }))
  expect(screen.getByText('denied')).toBeVisible()
})

it.each([200, 503])('ignores a late %s from an instance that is no longer selected', async status => {
  const { reads, switchTo } = setup()
  switchTo('second')
  await act(async () => reads[1].finish({ data: [{ ...saved, instance_id: 'second', message: 'Second robot' }], status: 200 }))
  await act(async () => reads[0].finish(status === 200 ? { data: [saved], status } : { error: { code: 'offline' }, status }))
  expect(screen.getByText('Second robot')).toBeVisible()
  expect(screen.queryByText(saved.message)).toBeNull()
})

it('keeps same-instance data on transient refresh failure but retires it after a denial', async () => {
  const { reads } = setup()
  await act(async () => reads[0].finish({ data: [saved], status: 200 }))
  act(() => screen.getByText('Read again').click())
  await act(async () => reads[1].finish({ error: { code: 'offline' }, status: 503 }))
  expect(screen.getByText(saved.message)).toBeVisible()
  act(() => screen.getByText('Read again').click())
  await act(async () => reads[2].finish({ error: { code: '42501' }, status: 403 }))
  expect(screen.getByText('denied')).toBeVisible()
  expect(screen.queryByText(saved.message)).toBeNull()
  act(() => screen.getByText('Read again').click())
  expect(reads).toHaveLength(3)
})

it('does not let a live patch invalidate the in-flight first page', async () => {
  const { reads, appendLive } = setup()
  appendLive()
  expect(screen.getByText('Loading')).toBeVisible()
  await act(async () => reads[0].finish({ data: [saved], status: 200 }))
  expect(screen.getByText('Persisted reply,Live reply')).toBeVisible()
  expect(reads).toHaveLength(1)
})