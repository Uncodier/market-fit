import { act, renderHook } from '@testing-library/react'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const mockToast = jest.fn(), mockGetContext = jest.fn(), mockFrom = jest.fn(), mockGetUser = jest.fn(), mockPost = jest.fn()
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))
jest.mock('@/app/services/context-service', () => ({ contextService: { getContextData: (...args: unknown[]) => mockGetContext(...args) } }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: mockFrom, auth: { getUser: mockGetUser } }) }))
jest.mock('@/app/services/api-client-service', () => ({ apiClient: { post: (...args: unknown[]) => mockPost(...args) } }))

const screen = { key: 'orders', title: 'Orders' }
const selected = { leads: [], contents: [], requirements: [], tasks: [], campaigns: [], quotations: [], deals: [], records: ['picked'] }
const records = [{ id: 'picked', diagram: { nodes: [] } }]
const baseContext = { records, recordContextOmittedIds: [], mediaType: 'text', output_type: 'text', parameters: {}, selected_context: selected }
const running: InstanceLog = { id: 'log', log_type: 'user_action', level: 'info', message: 'Working', created_at: '', details: { status: 'running' } }

function mount(busy = false) {
  const messageRef = { current: 'My question' }, logsRef = { current: busy ? [running] : [] }
  const onClearMessage = jest.fn(() => { messageRef.current = '' }), onPendingEnqueued = jest.fn(), onAddOptimisticMessage = jest.fn()
  // Even if a wider host object is supplied, only its canonical key and title belong in context.
  const origin = { ...screen, href: '/orders/private-row?secret=private-filter', selection: { id: 'private-id' } }
  const initialProps: { hostScreen?: HostScreenContext; instance: string; activity: string } = { hostScreen: origin, instance: 'instance', activity: 'ask' }
  const view = renderHook(({ hostScreen, instance, activity }: typeof initialProps) => useMessageSending({
    actor: 'actor', activeRobotInstance: { id: instance }, selectedActivity: activity, hostScreen, selectedContext: selected,
    skillSelection: { skill_mode: 'auto', skill_slugs: [] }, messageRef, logsRef, onClearMessage, onPendingEnqueued, onAddOptimisticMessage,
  }), { initialProps })
  const send = () => act(async () => { await view.result.current.handleSendMessage(undefined, [], true) })
  return { ...view, origin, initialProps, logsRef, onClearMessage, onPendingEnqueued, onAddOptimisticMessage, messageRef, send }
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.useFakeTimers()
  sessionStorage.clear()
  mockGetUser.mockResolvedValue({ data: { user: { id: 'actor' } } })
  mockGetContext.mockResolvedValue({ records, recordContextOmittedIds: [] })
  mockPost.mockResolvedValue({ success: true })
})
afterEach(() => jest.useRealTimers())

it('sends only the frozen screen label inside existing Ask context, on the first and subsequent bound turns', async () => {
  const view = mount()
  let resume!: () => void
  mockGetContext.mockImplementationOnce(() => new Promise(resolve => { resume = () => resolve({ records, recordContextOmittedIds: [] }) }))
  let first!: Promise<void>
  act(() => { first = view.result.current.handleSendMessage() })
  view.origin.title = 'Changed after submit'
  await act(async () => { resume(); await first })
  const payload = mockPost.mock.calls[0][1]
  expect(JSON.parse(payload.context)).toEqual({ ...baseContext, host_screen: screen })
  expect(payload).toMatchObject({ message: 'My question', instance_id: 'instance', system_prompt: 'answer', expected_results_amount: 1,
    request_id: view.onAddOptimisticMessage.mock.calls[0][1].request_id })
  expect(payload).not.toHaveProperty('screen_context')
  expect(payload).not.toHaveProperty('host_screen')
  expect(JSON.stringify(payload)).not.toMatch(/private-row|private-filter|private-id|Changed after submit/)
  const next = { key: 'orders.detail', title: 'Order detail' }
  view.rerender({ ...view.initialProps, hostScreen: next })
  view.messageRef.current = 'Follow-up question'
  await view.send()
  const followUp = mockPost.mock.calls[1][1]
  expect(followUp.instance_id).toBe('instance')
  expect(followUp.request_id).not.toBe(payload.request_id)
  expect(JSON.parse(followUp.context)).toEqual({ ...baseContext, host_screen: next })
})

it('guards the original Ask through remount and unknown status; only the same metadata can retry its request_id', async () => {
  mockPost.mockImplementation(async (_endpoint, _payload, options) => {
    expect(options.canSend('actor')).toBe(true)
    return { success: false, error: { code: 'ASSISTANT_STREAM_INTERRUPTED' } }
  })
  const first = mount()
  await first.send()
  const payload = mockPost.mock.calls[0][1]
  expect(payload.request_id).toBeTruthy()
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Orders|private-id|My question/)
  first.unmount()

  const read = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: null }) }
  mockFrom.mockReturnValue(read)
  const view = mount()
  await act(async () => { await jest.advanceTimersByTimeAsync(5 * 60_000) })
  expect(view.result.current.turnStatus.check?.phase).toBe('unknown')
  for (const hostScreen of [undefined, { ...screen, title: 'Another label' }, { key: 'assets', title: 'Assets' }]) {
    view.rerender({ ...view.initialProps, hostScreen })
    await view.send()
  }
  expect(mockPost).toHaveBeenCalledTimes(1)
  view.rerender(view.initialProps)
  view.logsRef.current = [running]
  await view.send() // Never convert this retry to queued work.
  expect(mockFrom.mock.calls.map(([table]) => table)).toEqual(['instance_logs'])
  expect(mockPost).toHaveBeenCalledTimes(1)
  view.logsRef.current = []
  mockPost.mockResolvedValueOnce({ success: true })
  await view.send()
  expect(mockPost).toHaveBeenCalledTimes(2)
  expect(mockPost.mock.calls[1][1]).toEqual(payload)
})

it.each(['ASSISTANT_EXECUTION_BUSY', 'PLAN_EXECUTION_BUSY'])('queues a manual Ask once after a definitive %s refusal with no visible running row', async code => {
  const view = mount()
  mockPost.mockImplementationOnce(async (_endpoint, _body, options) => {
    expect(options.canSend('actor')).toBe(true)
    return { success: false, status: 409, execution_started: false, error: { code } }
  })
  const insert = jest.fn(({ id }: { id: string }) => ({ select: () => ({ single: async () => ({ data: { id } }) }) }))
  mockFrom.mockReturnValue({ insert })
  const rollback = jest.fn()
  view.onAddOptimisticMessage.mockReturnValue(rollback)
  await view.send()
  expect(mockPost).toHaveBeenCalledTimes(1)
  expect(mockGetContext).toHaveBeenCalledTimes(1)
  expect(rollback).toHaveBeenCalledTimes(1)
  expect(insert).toHaveBeenCalledTimes(1)
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'actor', instance_id: 'instance',
    message: 'My question', status: 'pending', context: expect.objectContaining({ host_screen: screen, records }) }))
  expect(view.onPendingEnqueued).toHaveBeenCalledTimes(1)
  expect(view.onClearMessage).toHaveBeenCalledTimes(1)
  expect(view.result.current.turnStatus.check).toBeNull()
  expect(mockToast).not.toHaveBeenCalled()
})

it.each([
  [409, undefined, 'ASSISTANT_EXECUTION_BUSY'], [409, true, 'ASSISTANT_EXECUTION_BUSY'],
  [409, false, 'OTHER_CONFLICT'], [503, false, 'ASSISTANT_CAPACITY_FULL'],
])('never converts another rejection to pending work: %s/%s/%s', async (status, started, code) => {
  const view = mount()
  mockPost.mockResolvedValue({ success: false, status, execution_started: started, error: { code, message: 'Rejected' } })
  await view.send()
  expect(view.onPendingEnqueued).not.toHaveBeenCalled()
  expect(view.onClearMessage).not.toHaveBeenCalled()
  expect(mockGetUser).not.toHaveBeenCalled()
})

it.each(['pending', 'claimed', 'sent', 'absent'])('reconciles a lost insert ACK across remount without a direct POST: %s', async status => {
  const first = mount(true)
  const insert = jest.fn(({ id }: { id: string }) => ({ select: () => ({ single: async () => ({ data: { id } }) }) }))
  insert.mockImplementationOnce(() => ({ select: () => ({ single: () => new Promise(() => {}) }) }))
  const read = jest.fn().mockRejectedValueOnce(Error('Offline'))
  mockFrom.mockReturnValue({ insert, select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: read })
  let sending!: Promise<void>
  await act(async () => { sending = first.result.current.handleSendMessage(); await jest.advanceTimersByTimeAsync(20_001); await sending })
  expect(first.onClearMessage).not.toHaveBeenCalled()
  expect(insert).toHaveBeenCalledTimes(1)
  const id = insert.mock.calls[0][0].id
  expect(JSON.stringify(sessionStorage)).not.toContain('My question')
  first.unmount()
  read.mockResolvedValue({ data: status === 'absent' ? null : { id, status, message: 'My question', activity: 'ask' } })
  const next = mount(false)
  await next.send()
  expect(mockPost).not.toHaveBeenCalled()
  expect(next.onClearMessage).toHaveBeenCalledTimes(1)
  expect(insert).toHaveBeenCalledTimes(status === 'absent' ? 2 : 1)
  expect(insert.mock.calls.at(-1)?.[0].id).toBe(id)
})

it.each(['ask', 'robot', 'generate-video'])('freezes queued %s context while preserving its existing fields and later draft edits', async activity => {
  const view = mount(true)
  view.rerender({ ...view.initialProps, activity })
  const insert = jest.fn(({ id }: { id: string; context: unknown }) => ({ select: () => ({ single: async () => ({ data: { id } }) }) }))
  mockFrom.mockReturnValue({ insert })
  let resume!: () => void
  mockGetUser.mockImplementationOnce(() => new Promise(resolve => { resume = () => resolve({ data: { user: { id: 'actor' } } }) }))
  let pending!: Promise<void>
  await act(async () => { pending = view.result.current.handleSendMessage() })
  view.origin.key = 'later'
  view.messageRef.current = 'Edited while queuing'
  await act(async () => { resume(); await pending })
  expect(mockFrom).toHaveBeenCalledWith('instance_pending_work')
  expect(insert).toHaveBeenCalledTimes(1)
  const row = insert.mock.calls[0][0]
  expect(row).toMatchObject({ site_id: 'site', instance_id: 'instance', user_id: 'actor', message: 'My question', activity, status: 'pending' })
  expect(row.context).toEqual({ ...baseContext, expected_results_amount: 1, record_diagrams: [{ record_id: 'picked', diagram: records[0].diagram }],
    ...(activity === 'ask' && { host_screen: screen }), ...(activity === 'generate-video' && { mediaType: 'video', output_type: 'video' }) })
  expect(mockPost).not.toHaveBeenCalled()
  expect(view.onClearMessage).not.toHaveBeenCalled()
  expect(view.onPendingEnqueued).toHaveBeenCalledTimes(1)
})

it('does not clear a standalone draft when an identically worded embedded turn is recovered', async () => {
  mockPost.mockImplementation(async (_endpoint, _payload, options) => {
    expect(options.canSend('actor')).toBe(true)
    return { success: false, error: { code: 'ASSISTANT_STREAM_INTERRUPTED' } }
  })
  const first = mount()
  await first.send()
  first.unmount()
  mockFrom.mockReturnValue({ select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { status: 'completed', instance_id: 'instance' } }) })
  const view = mount()
  view.rerender({ ...view.initialProps, hostScreen: undefined })
  await act(async () => { await jest.advanceTimersByTimeAsync(5 * 60_000) })
  expect(view.result.current.turnStatus.check?.phase).toBe('completed')
  expect(view.onClearMessage).not.toHaveBeenCalled()
  expect(mockPost).toHaveBeenCalledTimes(1)
})

it.each(['current', 'left and returned', 'actor changed'])('handles queue preflight failure without inserting or clearing the draft: %s', async mode => {
  const view = mount(true)
  let resume!: () => void
  mockGetUser.mockImplementationOnce(() => new Promise((resolve, reject) => {
    resume = () => mode === 'actor changed' ? resolve({ data: { user: { id: 'other' } } }) : reject(Error('No session'))
  }))
  let pending!: Promise<void>
  await act(async () => { pending = view.result.current.handleSendMessage() })
  if (mode === 'left and returned') {
    view.rerender({ ...view.initialProps, instance: 'elsewhere' })
    view.rerender(view.initialProps)
  }
  await act(async () => { resume(); await pending })
  expect(mockFrom).not.toHaveBeenCalled()
  expect(mockPost).not.toHaveBeenCalled()
  expect(view.onClearMessage).not.toHaveBeenCalled()
  expect(view.onPendingEnqueued).not.toHaveBeenCalled()
  expect(mockToast).toHaveBeenCalledTimes(mode === 'left and returned' ? 0 : 1)
})