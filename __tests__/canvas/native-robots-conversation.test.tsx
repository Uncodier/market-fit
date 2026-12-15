import type { ComponentProps, ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import CanvasDetail from '@/app/canvas/[canvasId]/page'
import type { CanvasEditorProps } from '@/app/components/canvas/CanvasEditor'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { usePrivateConversation } from '@/app/components/screen-assistant/use-private-conversation'
import { SimpleMessagesView } from '@/app/components/simple-messages-view/conversation'
import { useSimpleMessagesView } from '@/app/components/simple-messages-view/use-simple-messages-view'
import { HelpButton } from '@/app/components/ui/help-button'
import { RobotsWorkspace } from '@/app/robots/robots-workspace'
import ids from '../../scripts/e2e/canvas-offline/identity.json'
import { createMessagesViewModel } from '../components/simple-messages-view/messages-view-fixture'

// Instrument the render entry, not the outer ConversationSurface. The adapters, lazy
// imports, timeline wrappers, Thinking indicator and floating dock all remain real.
jest.mock('@/app/components/simple-messages-view/conversation', () => {
  const actual = jest.requireActual<typeof import('@/app/components/simple-messages-view/conversation')>(
    '@/app/components/simple-messages-view/conversation')
  return { ...actual, SimpleMessagesView: jest.fn((props: ComponentProps<typeof actual.SimpleMessagesView>) =>
    <div data-testid="native-messages-view"><actual.SimpleMessagesView {...props} /></div>) }
})
jest.mock('@/app/components/screen-assistant/use-private-conversation', () => ({ usePrivateConversation: jest.fn() }))
jest.mock('@/app/components/simple-messages-view/use-simple-messages-view', () => ({ useSimpleMessagesView: jest.fn() }))

// Provide the signed-in fixture's read scope and a current selection without opening an editor or loading any logs.
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: ids.site } }) }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor: ids.actor, siteId: ids.site }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({
  isReady: true, verifiedWorkspaceLists: { actorId: ids.actor, siteId: ids.site }, canAccessNavKey: () => true,
  canvasFeatures: { editor: true, assistant: true },
}) }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
jest.mock('@/app/components/canvas/CanvasEditor', () => ({ CanvasEditor: ({ canvasId, onSelectionChange }: CanvasEditorProps) =>
  <button onClick={() => onSelectionChange?.({ label: 'Headline', hint: { schema_version: 1, screen_key: 'canvases',
    resource: { kind: 'canvas', id: canvasId, version: 1 }, selection: [{ kind: 'layer', id: 'headline' }], view: { mode: 'design' } } })}>
    Select Headline</button>,
}))

// Workspace-only tools, richer input controls and Markdown parsing are outside the render boundary under test.
jest.mock('@/app/services/use-mcp-tool-catalog', () => ({ useMcpToolCatalog: () => ({ catalog: [] }) }))
jest.mock('@/app/robots/requirement-runner-card', () => ({ RequirementRunnerCard: () => null }))
jest.mock('@/app/components/simple-messages-view/components/MessageInput', () => ({ MessageInput: () => <textarea aria-label="Workspace draft" /> }))
jest.mock('@/app/components/simple-messages-view/hooks/useUserProfile', () => ({ useUserProfile: () => ({ userProfile: null }) }))
jest.mock('@/app/records/response-record-actions', () => ({}))
jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: { children: ReactNode }) => <>{children}</> }))
jest.mock('remark-breaks', () => ({}))
jest.mock('remark-gfm', () => ({}))

beforeEach(() => { jest.clearAllMocks() })

function expectNativeHistory(history: HTMLElement, rowId: string, message: string, input: HTMLElement) {
  const props = jest.mocked(SimpleMessagesView).mock.lastCall?.[0]
  // The consumer must supply row data, not a complete parallel timeline as a child of a shared shell.
  expect(props).toMatchObject({ rows: [{ id: rowId }], thinkingLabel: expect.stringMatching(/^Thinking(?:…)?$/) })
  const view = screen.getByTestId('native-messages-view')
  expect(view).toContainElement(history)
  expect(view).toContainElement(input.closest('.chat-input-container'))
  const row = within(history).getByText(message).closest('[data-timeline-item-id]')
  expect(row).toHaveAttribute('data-timeline-item-id', rowId)
  expect(within(history).getByText(/^Thinking(?:…)?$/)).toBeVisible()
  expect(history).toHaveClass('overflow-y-auto')
  expect(props?.bottomPadding).toBeGreaterThan(0)
  const spacer = Array.from(history.querySelectorAll<HTMLElement>('[aria-hidden="true"]'))
    .find(el => el.style.height === `${props?.bottomPadding}px`)
  expect(spacer).toBeDefined()
  expect(history).not.toContainElement(input)
  expect(fetch).not.toHaveBeenCalled()
}

test('Canvas Help opens the Robots app; choosing Canvas selection shows a native private turn without reading the shared log', async () => {
  const message = 'Describe the selected layer'
  jest.mocked(usePathname).mockReturnValue(`/canvas/${ids.id}`)
  jest.mocked(usePrivateConversation).mockReturnValue({ draft: '', dismissed: false, phase: 'running', notice: '',
    turns: [{ id: 'private-turn', message }], setDraft: jest.fn(), dismiss: jest.fn(), submit: jest.fn(),
    startInstance: jest.fn(), stop: jest.fn() })
  const page = await CanvasDetail({ params: Promise.resolve({ canvasId: ids.id }), searchParams: Promise.resolve({}) })
  render(<WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>{page}</WorkspaceWithAssistant>)
  fireEvent.click(await screen.findByRole('button', { name: 'Select Headline' }))
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  const frame = screen.getByTitle('Robots conversation')
  expect(frame).toBeInstanceOf(HTMLIFrameElement)
  expect(frame).toHaveAttribute('src', '/robots?instance=new&artifact=true&help=true&helpScreen=canvasEditor')
  expect(frame).toBeVisible()
  expect(screen.getByRole('button', { name: 'Robots', pressed: true })).toBeVisible()
  expect(usePrivateConversation).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Canvas selection', pressed: false }))

  const history = await screen.findByRole('log', { name: 'Private Robots conversation' })
  expectNativeHistory(history, 'user-private-turn', message, screen.getByRole('textbox', { name: 'Message to Robots' }))
  expect(screen.getByTitle('Robots conversation')).toBe(frame)
  expect(frame).not.toBeVisible()
  expect(useSimpleMessagesView).not.toHaveBeenCalled()
})

test('ordinary Robots feeds its instance log to the same native view and keeps Latest in the composer dock', async () => {
  const message = 'Check the workspace', created = '2026-12-01T12:00:00Z'
  const model = createMessagesViewModel()
  model.shouldShowNewMakina = false; model.isEmpty = false; model.showJumpToLatest = true; model.bottomPadding = 96
  model.turnStatus.phase = 'running'
  model.processedTimeline = [{ type: 'log', timestamp: created, data: { id: 'action', instance_id: 'robot',
    log_type: 'user_action', level: 'info', message, created_at: created, details: { request_id: 'ordinary-turn' } } }]
  jest.mocked(useSimpleMessagesView).mockReturnValue(model)
  const props = { viewMode: 'agent', workspaceTabs: [], currentSite: { id: ids.site },
    activeRobotInstance: { id: 'robot', site_id: ids.site }, selectedInstanceId: 'robot', searchParams: new URLSearchParams(),
  } as unknown as ComponentProps<typeof RobotsWorkspace>
  render(<RobotsWorkspace {...props} />)

  const input = await screen.findByRole('textbox')
  expectNativeHistory(model.messagesContainerRef.current!, 'log-request-robot-ordinary-turn', message, input)
  const latest = screen.getByRole('button', { name: 'Jump to latest log' })
  expect(input.closest('.chat-input-container')).toContainElement(latest)
  fireEvent.click(latest)
  expect(model.jumpToLatestLogs).toHaveBeenCalledTimes(1)
  expect(usePrivateConversation).not.toHaveBeenCalled()
})