import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { CommandQueueBar } from '@/app/components/simple-messages-view/components/CommandQueueBar'
import { usePendingWork } from '@/app/components/simple-messages-view/hooks/usePendingWork'

const mockFrom = jest.fn(), mockPost = jest.fn(), mockToast = jest.fn(), refresh = jest.fn()
const channel = { on: jest.fn().mockReturnThis(), subscribe: jest.fn().mockReturnThis() }
jest.mock('@/app/services/context-service', () => ({ contextService: {} }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: mockFrom, channel: () => channel, removeChannel: jest.fn() }) }))
jest.mock('@/app/services/api-client-service', () => ({ apiClient: { post: (...args: unknown[]) => mockPost(...args) } }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))
const item = { id: 'pending', user_id: 'user', site_id: 'site', instance_id: 'instance', status: 'pending' as const,
  message: 'Next command', activity: 'ask', context: {}, created_at: '2026-12-27' }
const action = { id: 'action', user_id: 'user', source: 'assistant_route', mode: 'direct', plan_control: 'true', message: 'First command' }
const actions = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockReturnThis(), limit: jest.fn() }
const queue = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(), order: jest.fn() }

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  mockFrom.mockImplementation(table => table === 'instance_pending_work' ? queue : actions)
  actions.limit.mockResolvedValue({ data: [action] })
  queue.order.mockResolvedValue({ data: [item] })
  mockPost.mockResolvedValue({ success: true, data: { pending_id: item.id, cancelled_log_id: action.id } })
})
afterEach(() => jest.restoreAllMocks())

function useCommands(instance: string) { return usePendingWork(instance, 'site', 'user', refresh) }
function Bar() {
  const model = useCommands('instance')
  return <CommandQueueBar items={model.pendingWork} onSendNow={model.sendNow} onRefresh={model.refreshQueue}
    sendingId={model.sendingId} onEdit={jest.fn()} onRemove={model.removePending} />
}

it('refreshes without dispatch and confirms the exact active command before sending once', async () => {
  render(<Bar />)
  fireEvent.click(await screen.findByText('Check status'))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  expect(mockPost).not.toHaveBeenCalled()
  const button = screen.getByRole('button', { name: 'Send now' })
  queue.order.mockResolvedValue({ data: [] })
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(screen.queryByText(item.message)).toBeNull())
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining(action.message))
  for (const filter of [['instance_id', 'instance'], ['site_id', 'site'], ['trusted_user_action', true],
    ['log_type', 'user_action'], ['details->>status', 'running']]) expect(actions.eq).toHaveBeenCalledWith(...filter)
  expect(mockPost).toHaveBeenCalledTimes(1)
  expect(mockPost).toHaveBeenCalledWith('/api/robots/instance/pending-work/send-now',
    { pending_id: 'pending', instance_id: 'instance', user_log_id: 'action' }, expect.any(Object))
  const { canSend } = mockPost.mock.calls[0][2]
  expect(canSend('user')).toBe(true)
  expect(canSend('other')).toBe(false)
  expect(mockToast).not.toHaveBeenCalled()
})

it('sends without a cancellation target when idle, and never retries a racing conflict', async () => {
  actions.limit.mockResolvedValue({ data: [] })
  mockPost.mockResolvedValue({ success: false, status: 409, error: { message: 'Turn changed' } })
  render(<Bar />)
  fireEvent.click(await screen.findByRole('button', { name: 'Send now' }))
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Turn changed' })))
  expect(mockPost).toHaveBeenCalledTimes(1)
  expect(mockPost.mock.calls[0][1]).toEqual({ pending_id: 'pending', instance_id: 'instance' })
  expect(window.confirm).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled()
})

it('keeps an unconfirmed claim visible and read-only until the server settles it', async () => {
  queue.order.mockResolvedValue({ data: [{ ...item, status: 'claimed' }] })
  render(<Bar />)
  expect(await screen.findByText('Confirming execution…')).toBeVisible()
  expect(queue.in).toHaveBeenCalledWith('status', ['pending', 'claimed'])
  for (const title of ['Send now', 'Edit command', 'Remove']) expect(screen.getByTitle(title)).toBeDisabled()
  queue.order.mockResolvedValue({ data: [] })
  fireEvent.click(screen.getByText('Check status'))
  await waitFor(() => expect(screen.queryByText(item.message)).toBeNull())
  expect(mockPost).not.toHaveBeenCalled()
})

it.each(['declined', 'multiple', 'other owner', 'plan', 'read failed'])('leaves pending work alone: %s', async mode => {
  if (mode === 'declined') jest.mocked(window.confirm).mockReturnValue(false)
  if (mode === 'multiple') actions.limit.mockResolvedValue({ data: [action, { ...action, id: 'another' }] })
  if (mode === 'other owner') actions.limit.mockResolvedValue({ data: [{ ...action, user_id: 'other' }] })
  if (mode === 'plan') actions.limit.mockResolvedValue({ data: [{ ...action, mode: 'harness' }] })
  if (mode === 'read failed') actions.limit.mockResolvedValue({ data: null, error: {} })
  render(<Bar />)
  fireEvent.click(await screen.findByRole('button', { name: 'Send now' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  expect(window.confirm).toHaveBeenCalledTimes(mode === 'declined' ? 1 : 0)
  expect(mockPost).not.toHaveBeenCalled()
  expect(screen.getByText(item.message)).toBeVisible()
})

it('drops a late blocker lookup when the conversation changes', async () => {
  let finish!: (value: unknown) => void
  actions.limit.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { result, rerender } = renderHook(useCommands, { initialProps: 'instance' })
  await waitFor(() => expect(result.current.pendingWork).toEqual([item]))
  let pending!: Promise<void>
  act(() => { pending = result.current.sendNow(item.id) })
  queue.order.mockResolvedValue({ data: [] })
  rerender('next')
  await act(async () => { finish({ data: [action] }); await pending })
  expect(window.confirm).not.toHaveBeenCalled()
  expect(mockPost).not.toHaveBeenCalled()
  expect(result.current.pendingWork).toEqual([])
  expect(result.current.sendingId).toBeNull()
})