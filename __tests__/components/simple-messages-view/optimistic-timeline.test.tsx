import React from 'react'
import { randomUUID } from 'node:crypto'
import { TextDecoder } from 'node:util'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { WorkspaceMessagesView as SimpleMessagesView } from '@/app/components/simple-messages-view/workspace-messages'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const toast = jest.fn()
const from = jest.fn()
const channel = jest.fn()
const router = { push: jest.fn(), replace: jest.fn() }
const searchParams = new URLSearchParams()

// Exercise the real view/model, composer, send path, log state and Realtime.
// Ancillary selectors/plans and external service boundaries are isolated here.
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ isLayoutCollapsed: false }) }))
jest.mock('@/app/context/RobotsContext', () => ({ useRobots: () => ({ refreshRobots: jest.fn() }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/components/auth/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user' } }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => searchParams, usePathname: () => '/robots' }))
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ from, channel, removeChannel: jest.fn(), auth: { getSession: async () => ({ data: { session: { user: { id: 'user' }, access_token: 'test-token' } } }) } }),
}))
jest.mock('@/app/services/context-service', () => ({ contextService: { getContextData: async () => ({ records: [] }) } }))
jest.mock('@/app/components/simple-messages-view/hooks/useUserProfile', () => ({ useUserProfile: () => ({ userProfile: { name: 'Test User' } }) }))
jest.mock('@/app/components/simple-messages-view/hooks/useInstancePlans', () => ({
  useInstancePlans: () => ({ steps: [], instancePlans: [], completedPlans: [], isLoadingPlans: false, areAllStepsCompleted: () => true }),
}))
jest.mock('@/app/components/simple-messages-view/hooks/useRequirementStatus', () => ({ useRequirementStatus: () => ({ requirementStatuses: [] }) }))
jest.mock('@/app/components/simple-messages-view/hooks/useInstanceAssets', () => ({ useInstanceAssets: () => ({ assets: [] }) }))
jest.mock('@/app/components/simple-messages-view/hooks/usePendingWork', () => ({ usePendingWork: () => ({ pendingWork: [] }) }))
jest.mock('@/app/components/simple-messages-view/hooks/use-live-instance-logs', () => ({ useLiveInstanceLogs: jest.fn() }))
jest.mock('@/app/components/simple-messages-view/hooks/useAttachmentUpload', () => ({ useAttachmentUpload: () => ({ uploadFile: jest.fn(), isUploading: false }) }))
jest.mock('@/app/components/simple-messages-view/components/ActivitySelector', () => ({ ActivitySelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/SkillSelector', () => ({ SkillSelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/MediaParametersToolbar', () => ({ MediaParametersToolbar: () => null }))
jest.mock('@/app/components/simple-messages-view/components/InstanceContextUsage', () => ({ InstanceContextUsage: () => null }))
jest.mock('@/app/components/simple-messages-view/components/InstanceNodeChildren', () => ({ InstanceNodeChildren: () => null }))
jest.mock('@/app/components/ui/context-selector-modal', () => ({ ContextSelectorModal: () => null }))
jest.mock('@/app/components/context/context-mention-picker', () => ({ ContextMentionPicker: () => null }))
jest.mock('@/app/records/response-record-actions', () => ({ syncAiFeedbackRecord: jest.fn(), createResponseRecord: jest.fn() }))
jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('remark-breaks', () => ({ __esModule: true, default: jest.fn() }))

const originalResizeObserver = globalThis.ResizeObserver
beforeEach(() => {
  jest.clearAllMocks()
  window.localStorage.clear()
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(() => { globalThis.ResizeObserver = originalResizeObserver })

it('shows the first reply in ordinary Help from the admitted instance timeline without a second send', async () => {
  const instance = randomUUID(), userLog = randomUUID(), prompt = 'What can I do here?', answer = 'Start with a new order.'
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(),
    abortSignal: jest.fn().mockReturnThis(), limit: jest.fn() }
  from.mockImplementation(table => { expect(table).toBe('instance_logs'); return query })
  channel.mockReturnValue({ on: jest.fn().mockReturnThis(), subscribe: jest.fn().mockReturnThis() })
  const originalDecoder = globalThis.TextDecoder
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder })
  const emit = (type: string) => Buffer.from(`event: ${type}\ndata: ${JSON.stringify({ type, success: true, instance_id: instance, user_log_id: userLog })}\n\n`)
  let finish!: () => void
  const terminal = new Promise(resolve => { finish = () => resolve({ done: false, value: emit('completed') }) })
  const reader = { read: jest.fn().mockResolvedValueOnce({ done: false, value: emit('accepted') })
    .mockReturnValueOnce(terminal),
    cancel: async () => {}, releaseLock: () => {} }
  jest.mocked(fetch).mockImplementation(async (url, init) => {
    expect(url).toBe('/api/robots/instance/assistant')
    const payload = JSON.parse(String(init?.body))
    expect(payload.message).toBe(prompt); expect(payload.instance_id).toBeUndefined()
    const rows = [
      { id: randomUUID(), log_type: 'agent_action', message: answer, parent_log_id: userLog, instance_id: instance, site_id: 'site',
        level: 'info', created_at: '2026-10-01T12:00:01Z', details: { response_type: 'assistant_response' } },
      { id: userLog, log_type: 'user_action', message: prompt, user_id: 'user', instance_id: instance, site_id: 'site',
        trusted_user_action: true, level: 'info', created_at: '2026-10-01T12:00:00Z',
        details: { request_id: payload.request_id, status: 'completed', prompt_source: 'assistant_route' } },
    ]
    query.limit.mockResolvedValue({ data: rows, error: null })
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }), body: { getReader: () => reader } } as unknown as Response
  })
  function Help() {
    const [id, select] = React.useState<string>()
    return <SimpleMessagesView key={id ?? 'new'} assistantPane activeRobotInstance={id ? { id, status: 'completed' } : null}
      onAssistantInstanceAdmitted={select} />
  }
  try {
    const standaloneDraft = JSON.stringify('An unsent draft from standalone Robots')
    localStorage.setItem('input-cache-chat-new', standaloneDraft)
    render(<SWRConfig value={{ provider: () => new Map() }}><Help /></SWRConfig>)
    const input = screen.getByRole('textbox')
    expect(input).toHaveValue('')
    fireEvent.change(input, { target: { value: prompt } }); fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(2))
    // The answer comes from the new instance's persisted logs, even while the
    // admission stream is still open. A completed frame is not a transcript.
    expect(await screen.findByText(answer)).toBeVisible()
    expect(screen.getAllByText(prompt)).toHaveLength(1)
    expect(query.eq).toHaveBeenCalledWith('instance_id', instance)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('input-cache-chat-new')).toBe(standaloneDraft)
  } finally {
    await act(async () => { finish() })
    Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: originalDecoder })
    window.sessionStorage.clear()
  }
})

it.each([
  { outcome: 'confirmed', message: 'Show my message now' },
  { outcome: 'confirmed', message: '' },
  { outcome: 'confirmed', message: ' \n ' },
  { outcome: 'confirmed', message: null },
  { outcome: 'confirmed', message: undefined },
  { outcome: 'rejected', message: '' },
])('keeps the visible prompt through $outcome with persisted content $message', async ({ outcome, message }) => {
  let emit!: (payload: { eventType: 'INSERT' | 'UPDATE'; new: InstanceLog }) => void
  const subscription: { on: jest.Mock; subscribe: jest.Mock } = {
    on: jest.fn((_event, _filter, callback) => { emit = callback; return subscription }),
    subscribe: jest.fn(callback => { callback('SUBSCRIBED'); return subscription }),
  }
  channel.mockReturnValue(subscription)
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(),
    abortSignal: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue({ data: [], error: null }),
  }
  from.mockImplementation(table => {
    if (table !== 'instance_logs') throw new Error(`Unexpected table: ${table}`)
    return query
  })
  let respond!: (response: Response) => void
  jest.mocked(fetch).mockImplementation(() => new Promise(resolve => { respond = resolve }))
  const { unmount } = render(<SWRConfig value={{ provider: () => new Map() }}>
    <SimpleMessagesView activeRobotInstance={{ id: 'instance', status: 'completed' }} />
  </SWRConfig>)
  const composer = await screen.findByRole('textbox')
  fireEvent.change(composer, { target: { value: 'Show my message now' } })
  fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter' })

  expect(screen.getAllByText('Show my message now')).toHaveLength(1)
  expect(screen.getByText('Thinking')).toBeInTheDocument()
  expect(screen.queryByText('Running')).not.toBeInTheDocument()
  const preview = screen.getByText('Show my message now')
  const previewRow = preview.closest('[data-timeline-item-id]')
  const workflowMeta = screen.getByText('Sending').parentElement
  expect(screen.queryByTitle('Cancel')).not.toBeInTheDocument()
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const [, options] = jest.mocked(fetch).mock.calls[0]
  const payload = JSON.parse(String(options?.body))
  expect(payload.request_id).toEqual(expect.any(String))

  const saved = {
    id: 'persisted-user-message', instance_id: 'instance', site_id: 'site', user_id: 'user', trusted_user_action: true,
    log_type: 'user_action', level: 'info',
    message, created_at: new Date().toISOString(),
    details: { request_id: payload.request_id, status: 'running', prompt_source: 'assistant_route', lifecycle_owner: 'api' },
  } as InstanceLog
  if (outcome === 'confirmed') {
    act(() => { emit({ eventType: 'INSERT', new: saved }) })
    expect(screen.getAllByText('Show my message now')).toHaveLength(1)
    expect(screen.getByText('Show my message now')).toBe(preview)
    expect(preview.closest('[data-timeline-item-id]')).toBe(previewRow)
    expect(screen.getByText('Running').parentElement).toBe(workflowMeta)
    expect(screen.getByTitle('Cancel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  }
  const originalTextDecoder = Object.getOwnPropertyDescriptor(globalThis, 'TextDecoder')
  Object.defineProperty(globalThis, 'TextDecoder', { configurable: true, value: TextDecoder })
  try {
    await act(async () => { respond(outcome === 'confirmed' ? {
      ok: true, status: 200, headers: { get: () => 'text/event-stream' },
      body: { getReader: () => ({
        read: async () => ({ value: Buffer.from('event: completed\ndata: {"success":true}\n\n'), done: false }),
        cancel: async () => {}, releaseLock: () => {},
      }) },
    } as unknown as Response : {
      ok: false, status: 409,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({
        success: false, execution_started: false,
        error: { code: 'ASSISTANT_EXECUTION_BUSY', message: 'This assistant execution is already in progress' },
      }),
    } as unknown as Response) })
  } finally {
    if (originalTextDecoder) Object.defineProperty(globalThis, 'TextDecoder', originalTextDecoder)
    else Reflect.deleteProperty(globalThis, 'TextDecoder')
  }
  if (outcome === 'confirmed') {
    expect(composer).toHaveValue('')
    expect(screen.getAllByText('Show my message now')).toHaveLength(1)
    act(() => { emit({ eventType: 'UPDATE', new: { ...saved, message: '' } }) })
    expect(screen.getByText('Show my message now')).toBe(preview)
    expect(preview.closest('[data-timeline-item-id]')).toBe(previewRow)
  } else {
    expect(composer).toHaveValue('Show my message now')
    expect(screen.queryByText('Show my message now')).not.toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Assistant is busy' }))
  }
  expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(1)
  unmount()
})