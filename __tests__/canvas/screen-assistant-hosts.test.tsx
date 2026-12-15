import { fireEvent, render, screen } from '@testing-library/react'
import { HelpButton } from '@/app/components/ui/help-button'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { usePathname, useSearchParams } from 'next/navigation'
import { ScreenAccessProvider } from '@/app/context/ScreenAccessContext'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'
import CanvasPage from '@/app/canvas/page'
import { CanvasEditorScreen } from '@/app/canvas/CanvasEditorScreen'
import type { CanvasEditorProps } from '@/app/components/canvas/CanvasEditor'
import { CardWithAssistant } from '@/app/components/screen-assistant/CardWithAssistant'
import AssetsPage from '@/app/assets/page'

const mockActor = '10000000-0000-4000-8000-000000000001', mockSite = '10000000-0000-4000-8000-000000000002'
const mockId = '10000000-0000-4000-8000-000000000003'
const nodeId = '10000000-0000-4000-8000-000000000004', instanceId = '10000000-0000-4000-8000-000000000005'
const base = { actor_id: mockActor, site_id: mockSite, role: 'marketing', blocked_screens: [] as string[], location_restricted: false,
  canvas_features: { editor: true, assistant: true, media: false }, screen_assistant: true }
let mockRow: Record<string, unknown>, mockTargetReadable = true, mockActiveSite = mockSite
const mockEditor = () => ({ label: null, hint: { schema_version: 1 as const, screen_key: 'canvases' as const,
  resource: { kind: 'canvas' as const, id: mockId, version: 4 }, selection: [], view: { mode: 'design' as const } } })

// Exercise the real workspace parser → screen projection → feature hook →
// mounted host. Only the workspace read, list data and heavy editor are fixtures.
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({
  actor: mockActor, siteId: mockSite, read: parseWorkspaceScreenScope(mockRow, mockActor, mockSite), retry: jest.fn(),
}) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: mockActiveSite }, isLoading: false }),
  useOptionalSite: () => ({ currentSite: { id: mockActiveSite }, isLoading: false }) }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/assets/actions', () => ({}))
jest.mock('swr', () => ({ __esModule: true, default: (key: string[] | null) => ({ data: key?.[0] === 'assets'
  ? [{ site_id: mockSite, id: mockId, name: 'Fixture', file_type: 'image/png', file_size: 512, file_path: '/offline.png', tags: [] }] : [] }) }))
jest.mock('@/app/components/canvas/library/use-canvas-list', () => ({ useCanvasList: () => ({ items: [], canCreate: true }) }))
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => function EditorProjection({ onSelectionChange }: CanvasEditorProps) {
  const React = jest.requireActual<typeof import('react')>('react')
  React.useEffect(() => { onSelectionChange?.(mockTargetReadable ? mockEditor() : null) }, [onSelectionChange])
  return <div>Editor controls</div>
} }))

type Host = 'collection' | 'editor' | 'card' | 'assets'
function View({ host, compact = false }: { host: Host; compact?: boolean }) {
  const s = mockEditor()
  return <ScreenAccessProvider><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>{host === 'collection' ? <CanvasPage /> : host === 'editor' ? <CanvasEditorScreen canvasId={mockId} /> : host === 'assets' ? <AssetsPage /> :
    <CardWithAssistant enabled detail={compact ? 'compact' : 'full'} actorId={mockActor} siteId={mockSite} instanceId={instanceId} instanceNodeId={nodeId}
      canvasId={mockId} readOnly={false} selection={mockTargetReadable ? { ...s, hint: { ...s.hint, screen_key: 'contentCreator' } } : null}
      freezeBeforeSend={jest.fn()} onReceipt={jest.fn()}>Card editor</CardWithAssistant>}</WorkspaceWithAssistant></ScreenAccessProvider>
}
const toggle = () => document.querySelector('[data-screen-assistant-ready]') ? screen.queryByRole('button', { name: 'Help' }) :
  screen.queryByRole('button', { name: /^(Assistant|Ask Robots about Fixture)$/ })
beforeEach(() => {
  mockRow = { ...base }; mockTargetReadable = true; mockActiveSite = mockSite
  jest.mocked(usePathname).mockReturnValue('')
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  jest.mocked(fetch).mockClear(); sessionStorage.clear()
})

test.each(['collection','editor','card','assets'] as Host[])('%s requires its hosts, verified workspace and both Robots screens; never opens work on mount', host => {
  const view = render(<View host={host} />)
  expect(toggle()).toBeVisible()
  for (const key of ['robots','aiWorkspace', ...(host === 'assets' ? ['assets'] : host === 'card' ? ['canvases','contentCreator'] : ['canvases'])]) {
    mockRow = { ...base, blocked_screens: [key] }; view.rerender(<View host={host} />); expect(toggle()).toBeNull()
  }
  for (const change of [{ location_restricted: true }, { actor_id: instanceId }, { site_id: instanceId }]) {
    mockRow = { ...base, ...change }; view.rerender(<View host={host} />); expect(toggle()).toBeNull()
  }
  mockRow = { ...base }; mockActiveSite = instanceId; view.rerender(<View host={host} />); expect(toggle()).toBeNull()
  mockActiveSite = mockSite; jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams('artifact=true') as ReturnType<typeof useSearchParams>)
  view.rerender(<View host={host} />); expect(toggle()).toBeNull(); expect(fetch).not.toHaveBeenCalled()
})

test.each(['collection','editor','card'] as Host[])('%s follows Canvas flags rather than the independent Assets rollout', host => {
  mockRow = { ...base, screen_assistant: false, blocked_screens: ['assets'] }
  const view = render(<View host={host} />); expect(toggle()).toBeVisible()
  mockRow = { ...base, canvas_features: { ...base.canvas_features, assistant: false } }
  view.rerender(<View host={host} />); expect(toggle()).toBeNull()
  expect(screen.getByText(host === 'collection' ? 'No canvases yet' : host === 'card' ? 'Card editor' : 'Editor controls')).toBeVisible()
  mockRow = { ...base, canvas_features: { ...base.canvas_features, editor: false } }; view.rerender(<View host={host} />); expect(toggle()).toBeNull()
})

test.each(['editor','card'] as Host[])('%s needs a current readable object projection', host => {
  mockTargetReadable = false; render(<View host={host} />); expect(toggle()).toBeNull()
})

test.each(['no readable projection', 'private assistant disabled'])('editor Help stays FAQ-only with %s, even with ordinary Robots access', reason => {
  jest.mocked(usePathname).mockReturnValue(`/canvas/${mockId}`)
  if (reason === 'no readable projection') mockTargetReadable = false
  else mockRow = { ...base, canvas_features: { ...base.canvas_features, assistant: false } }
  render(<View host="editor" />)
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(screen.queryByTitle('Robots conversation')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Help with Canvas editor' })).toBeVisible()
  expect(screen.getByText('The Canvas assistant is unavailable. You can still use the editor guides below.')).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message to Robots' })).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

test('the Canvas library can still open ordinary Help when collection Ask is disabled', () => {
  jest.mocked(usePathname).mockReturnValue('/canvas')
  mockRow = { ...base, canvas_features: { ...base.canvas_features, assistant: false } }
  render(<View host="collection" />)
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(screen.getByTitle('Robots conversation')).toHaveAttribute('src', '/robots?instance=new&artifact=true&help=true&helpScreen=canvases')
})

test('a permitted wide editor opens Assistant; revocation retires the pane without removing the editor', async () => {
  const size = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1200, top: 64 } as DOMRect)
  try {
    const view = render(<View host="editor" />)
    expect(await screen.findByRole('textbox', { name: 'Message to Robots' })).toBeVisible()
    const host = screen.getByText('Editor controls')
    mockRow = { ...base, blocked_screens: ['robots'] }; view.rerender(<View host="editor" />)
    expect(screen.queryByLabelText('Robots assistant')).toBeNull(); expect(toggle()).toBeNull()
    expect(screen.getByText('Editor controls')).toBe(host); expect(fetch).not.toHaveBeenCalled()
  } finally { size.mockRestore() }
})

test('compact cards never offer a nested pane', () => { render(<View host="card" compact />); expect(toggle()).toBeNull() })

test.each(['collection', 'assets'] as const)('%s keeps the same screen toolbar outside the open overlay and split pane', async host => {
  const size = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 390, top: 135 } as DOMRect)
  try {
    render(<View host={host} />)
    const viewButton = screen.getByRole('button', { name: 'Grid view' })
    fireEvent.click(toggle()!)
    for (const role of ['dialog', 'complementary']) {
      const pane = await screen.findByRole(role, { name: 'Robots assistant' })
      expect(screen.getByRole('button', { name: 'Grid view' })).toBe(viewButton)
      expect(pane.parentElement).not.toContainElement(viewButton)
      expect(viewButton.closest('[inert]')).toBeNull()
      size.mockReturnValue({ width: 1200, top: 135 } as DOMRect)
      fireEvent(window, new Event('resize'))
    }
  } finally { size.mockRestore() }
})

test('Assets grid and list use exact top-level screen_assistant, independent of Canvas access; an agent picker does not host Robots', () => {
  const view = render(<View host="assets" />)
  for (const value of [undefined, false, 'true']) {
    mockRow = { ...base, screen_assistant: value, canvas_features: { ...base.canvas_features, screen_assistant: true } }
    view.rerender(<View host="assets" />); expect(toggle()).toBeNull()
  }
  mockRow = { ...base, canvas_features: null, blocked_screens: ['canvases','contentCreator'] }; view.rerender(<View host="assets" />)
  expect(toggle()).toBeVisible(); fireEvent.keyDown(screen.getByRole('button', { name: 'Grid view' }), { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('button', { name: 'List view' })); expect(toggle()).toBeVisible()
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(`agent=${nodeId}`) as ReturnType<typeof useSearchParams>); view.rerender(<View host="assets" />)
  expect(toggle()).toBeNull(); expect(fetch).not.toHaveBeenCalled()
})

test('Help opens the general assistant without navigating when no selected asset claims it', () => {
  jest.mocked(usePathname).mockReturnValue('/assets')
  render(<View host="assets" />)
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(screen.getByRole('complementary', { name: 'Screen help' }).querySelector('header')).toBeNull()
  expect(screen.getByTitle('Robots conversation')).toHaveAttribute('src', '/robots?instance=new&artifact=true&help=true&helpScreen=assets')
  fireEvent.click(screen.getByRole('button', { name: 'Close help' }))
  expect(screen.queryByTitle('Robots conversation')).toBeNull()
})

test('selecting an asset beside general Help switches to its contextual pane, never a second rail', async () => {
  const size = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1440, top: 64 } as DOMRect)
  try {
    render(<View host="assets" />)
    const help = screen.getByRole('button', { name: 'Help' })
    fireEvent.click(help)
    expect(screen.getByTitle('Robots conversation')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Ask Robots about Fixture' }))
    expect(await screen.findByText('Using selection: Fixture')).toBeVisible()
    expect(screen.queryByTitle('Robots conversation')).toBeNull()
    fireEvent.click(help)
    expect(screen.getAllByRole('complementary', { name: 'Robots assistant' })).toHaveLength(1)
    expect(fetch).not.toHaveBeenCalled()
  } finally { size.mockRestore() }
})

test('screen-bound assistant opens a guide from the composer without hiding or replacing its draft', async () => {
  render(<View host="assets" />)
  fireEvent.click(screen.getByRole('button', { name: 'Ask Robots about Fixture' }))
  const composer = await screen.findByRole('textbox', { name: 'Message to Robots' })
  fireEvent.change(composer, { target: { value: 'Unsent asset question' } })
  fireEvent.keyDown(screen.getByRole('tab', { name: 'FAQ' }), { key: 'Enter' })
  const question = screen.getByRole('button', { name: 'Use a specific file in an assistant request' })
  expect(composer.closest('.chat-input-container')).toContainElement(question)
  fireEvent.click(question)
  expect(screen.getByText(/correct file appears under Using selection/)).toBeVisible()
  expect(composer).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Close guide' }))
  expect(composer).toBeVisible()
  expect(composer).toHaveValue('Unsent asset question')
  expect(fetch).not.toHaveBeenCalled()
})
