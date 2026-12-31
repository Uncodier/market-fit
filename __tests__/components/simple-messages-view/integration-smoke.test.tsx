import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { WorkspaceMessagesView as SimpleMessagesView } from '@/app/components/simple-messages-view/workspace-messages'
import { useSimpleMessagesView } from '@/app/components/simple-messages-view/use-simple-messages-view'
import { apiClient } from '@/app/services/api-client-service'

const mockToast = jest.fn()
const mockDatabaseRequest = jest.fn(() => { throw new Error('Unexpected database request without an instance') })
const mockSite = { currentSite: { id: 'smoke-site' } }
const mockRouter = { push: jest.fn(), replace: jest.fn() }
const mockSearchParams = new URLSearchParams()
const mockRefreshRobots = jest.fn()

// Keep the view, model, composer, and instance/state hooks real. Only host/service boundaries are replaced.
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => mockSite }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ isLayoutCollapsed: false }) }))
jest.mock('@/app/context/RobotsContext', () => ({ useRobots: () => ({ refreshRobots: mockRefreshRobots }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => null }))
jest.mock('@/app/components/auth/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'smoke-user' } }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter, useSearchParams: () => mockSearchParams, usePathname: () => '/robots',
}))
jest.mock('@/app/services/user-service', () => ({
  getUserData: jest.fn().mockResolvedValue({ name: 'Smoke User', avatar_url: null }),
}))
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ from: () => mockDatabaseRequest(), channel: () => mockDatabaseRequest() }),
}))
jest.mock('@/app/records/response-record-actions', () => ({
  syncAiFeedbackRecord: jest.fn(), createResponseRecord: jest.fn(),
  getResponseRecordCategories: jest.fn().mockResolvedValue({ categories: [] }),
}))
jest.mock('react-markdown', () => ({
  __esModule: true, default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('remark-breaks', () => ({ __esModule: true, default: jest.fn() }))

it('mounts the real empty-instance model and composer without starting instance requests or reporting errors', async () => {
  const originalResizeObserver = globalThis.ResizeObserver
  const errors = jest.spyOn(console, 'error')
  const fetchMock = jest.mocked(fetch)
  fetchMock.mockReset()
  fetchMock.mockImplementation(async input => {
    if (String(input).startsWith('/api/robots/instance/effort?')) {
      return { ok: true, json: async () => ({ reasoning_effort: null, supported: true }) } as Response
    }
    if (input === '/api/connectors/connections?site_id=smoke-site') {
      return { ok: true, json: async () => ({ items: [] }) } as Response
    }
    if (input !== '/api/skills?site_id=smoke-site') throw new Error(`Unexpected request: ${String(input)}`)
    return { ok: true, json: async () => ({ skills: [] }) } as Response
  })
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.localStorage.clear()
  jest.clearAllMocks()

  try {
    expect(jest.isMockFunction(useSimpleMessagesView)).toBe(false)
    const { unmount } = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <SimpleMessagesView />
      </SWRConfig>,
    )
    await act(async () => {})
    const composer = screen.getByRole('textbox')
    expect(composer).toBeEnabled()
    expect(composer).toHaveValue('')
    expect(composer).toHaveAttribute('placeholder', 'How can I help you today?')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()

    fireEvent.change(composer, { target: { value: 'Draft without starting an agent' } })
    expect(composer).toHaveValue('Draft without starting an agent')
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    await waitFor(() => expect(window.localStorage.getItem('input-cache-chat-new')).toContain('Draft without starting an agent'))

    const brain = await screen.findByRole('button', { name: 'Reasoning effort: 2 · GPT-6.2 Sol · Medium' })
    composer.focus()
    fireEvent.mouseEnter(brain)
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuemax', '10')
    expect(composer).toHaveFocus()
    const panel = brain.closest('[data-brain]')!
    expect(panel).toContainElement(screen.getByRole('slider'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(panel.querySelectorAll('button')).toHaveLength(1)
    expect(panel.querySelector('[data-brain-value] strong')).toHaveTextContent(/^Medium$/)
    const track = screen.getByRole('slider').closest<HTMLElement>('[data-slider-root]')!
    jest.spyOn(track, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 100 } as DOMRect)
    track.setPointerCapture = jest.fn()
    track.hasPointerCapture = () => true
    track.releasePointerCapture = jest.fn()
    for (const type of ['pointerdown', 'pointerup']) fireEvent(track, new MouseEvent(type, { clientX: 99, bubbles: true }))
    expect(panel.querySelector('[data-brain-value] strong')).toHaveTextContent(/^Max$/)
    expect(brain).toHaveAccessibleName('Reasoning effort: 10 · GPT-6.3 Astra · Max')
    fireEvent.mouseLeave(panel)
    await waitFor(() => expect(screen.queryByRole('slider')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'More options' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select connector' }))
    expect(screen.getByRole('link', { name: 'Add New Connector' })).toHaveAttribute('href', '/connectors')
    expect(await screen.findByText('No usable connectors in this workspace.')).toBeInTheDocument()
    expect(composer).toHaveValue('Draft without starting an agent')

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/robots/instance/effort?site_id=smoke-site&user_id=smoke-user',
      '/api/skills?site_id=smoke-site', '/api/connectors/connections?site_id=smoke-site'])
    expect(mockDatabaseRequest).not.toHaveBeenCalled()
    expect(mockToast).not.toHaveBeenCalled()
    expect(errors).not.toHaveBeenCalled()
    unmount()
  } finally {
    errors.mockRestore()
    globalThis.ResizeObserver = originalResizeObserver
    window.localStorage.clear()
  }
})

it('opens embedded tools before the first Canvas Ask without creating an instance or losing the draft', async () => {
  const original = globalThis.ResizeObserver
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ skills: [] }) } as Response)
  const createCanvasInstance = jest.fn()
  try {
    render(<SWRConfig value={{ provider: () => new Map() }}>
      <SimpleMessagesView assistantPane hostScreen={{ key: 'canvasEditor', title: 'Canvas' }}
        createCanvasInstance={createCanvasInstance} beginCanvasTurn={jest.fn()} />
    </SWRConfig>)
    const input = screen.getByRole('textbox')
    expect(screen.queryByText(/saved Canvas and selection|clip audio to Azure|selection or filters/i)).toBeNull()
    fireEvent.change(input, { target: { value: 'Change the title' } })
    const plus = screen.getByRole('button', { name: 'More options' })
    expect(plus).toBeEnabled()
    fireEvent.click(plus)
    const skills = screen.getByRole('button', { name: 'Select skills' })
    expect(screen.getByRole('button', { name: 'Add context' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Attach file' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Select connector|Add secret/ })).toBeNull()
    fireEvent.click(skills)
    expect(screen.getByRole('group', { name: 'Skill selection options' })).toBeVisible()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(plus).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(plus).toHaveFocus())
    expect(input).toHaveValue('Change the title')
    expect(createCanvasInstance).not.toHaveBeenCalled()
  } finally {
    globalThis.ResizeObserver = original
  }
})

it.each([true, false])('only attaches the host descriptor from the ordinary embedded view, assistantPane=%s', async assistantPane => {
  const post = jest.spyOn(apiClient, 'post').mockResolvedValue({ success: true })
  const original = globalThis.ResizeObserver
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ skills: [] }) } as Response)
  const hostScreen = { key: 'assets', title: 'Assets' }
  try {
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <SimpleMessagesView assistantPane={assistantPane} hostScreen={hostScreen} />
    </SWRConfig>)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'What can I do here?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const [[endpoint, payload]] = post.mock.calls
    expect(endpoint).toBe('/api/robots/instance/assistant')
    const context = JSON.parse(payload.context)
    if (assistantPane) expect(context.host_screen).toEqual(hostScreen)
    else expect(context).not.toHaveProperty('host_screen')
    expect(payload).not.toHaveProperty('screen_context')
    view.unmount()
  } finally {
    post.mockRestore()
    globalThis.ResizeObserver = original
    window.localStorage.clear()
  }
})