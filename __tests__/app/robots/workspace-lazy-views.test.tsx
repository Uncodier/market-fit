import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { RobotsWorkspace } from '@/app/robots/robots-workspace'
import type { WorkspaceMessagesViewProps } from '@/app/components/simple-messages-view/types'
import type { McpCatalogTool } from '@/app/components/workflows/types'

const { ReadonlyURLSearchParams } = jest.requireActual<typeof import('next/navigation')>('next/navigation')
const mockLoad = jest.fn()
const mockMessages = jest.fn()
let mockAllowed: string[] = []
let mockCatalog: McpCatalogTool[] = []
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({
  isReady: true, verifiedWorkspaceLists: { siteId: 'site', actorId: 'member', isAdmin: false },
  canAccessNavKey: (key: string) => mockAllowed.includes(key),
}) }))
jest.mock('@/app/services/use-mcp-tool-catalog', () => ({ useMcpToolCatalog: (enabled: boolean) => ({
  catalog: enabled ? mockCatalog : [], loading: false, error: null, retry: jest.fn(),
}) }))
jest.mock('@/app/components/simple-messages-view/workspace-messages', () => {
  mockLoad('messages')
  return { WorkspaceMessagesView: (props: WorkspaceMessagesViewProps) => { mockMessages(props); return <div>Messages {props.activeRobotInstance?.id ?? 'new'}</div> } }
})

jest.mock('@/app/components/workflows/workflow-panel', () => {
  mockLoad('workflow')
  return { WorkflowPanel: ({ activeInstanceId }: { activeInstanceId: string }) => <div>Workflow {activeInstanceId}</div> }
})
jest.mock('@/app/components/agents/imprenta-panel', () => {
  mockLoad('canvas')
  return { ImprentaPanel: ({ activeInstanceId }: { activeInstanceId: string }) => <div>Canvas {activeInstanceId}</div> }
})
jest.mock('@/app/components/skeletons/messages-skeleton', () => ({ MessagesSkeleton: () => <div>Loading messages</div> }))
jest.mock('@/app/components/skeletons/workflow-skeleton', () => ({ WorkflowSkeleton: () => <div>Loading workflow</div> }))
jest.mock('@/app/components/ui/responsive-tabs-list', () => ({ ResponsiveTabsList: () => null }))
jest.mock('@/app/robots/screen-metadata', () => ({ getScreenMetadata: jest.fn() }))
jest.mock('@/app/robots/requirement-runner-card', () => ({ RequirementRunnerCard: () => null }))

function props(viewMode: 'imprenta' | 'workflow' | 'agent', instanceId = 'a') {
  return {
    viewMode, isCanvasMode: viewMode !== 'agent', workspaceTabs: [], hasBrowserContent: false,
    activeRobotInstance: { id: instanceId, site_id: 'site' }, selectedInstanceId: instanceId, currentSite: { id: 'site' }, siteChangeKey: 0,
    isMobile: false, searchParams: new ReadonlyURLSearchParams(),
  } as unknown as ComponentProps<typeof RobotsWorkspace>
}

it('loads only the selected panel, renders skeletons, and switches mutually exclusive views with current props', async () => {
  expect(mockLoad).not.toHaveBeenCalled()
  const view = render(<RobotsWorkspace {...props('imprenta')} />)
  await screen.findByText('Canvas a')
  expect(mockLoad.mock.calls).toEqual([['canvas']])

  view.rerender(<RobotsWorkspace {...props('workflow', 'b')} />)
  expect(screen.getByText('Loading workflow')).toBeInTheDocument()
  expect(screen.queryByText('Canvas a')).not.toBeInTheDocument()
  await screen.findByText('Workflow b')
  expect(mockLoad.mock.calls).toEqual([['canvas'], ['workflow']])

  view.rerender(<RobotsWorkspace {...props('agent', 'c')} />)
  expect(screen.getByText('Loading messages')).toBeInTheDocument()
  expect(screen.queryByText('Workflow b')).not.toBeInTheDocument()
  await screen.findByText('Messages c')
  expect(mockLoad.mock.calls).toEqual([['canvas'], ['workflow'], ['messages']])

  await act(async () => view.rerender(<RobotsWorkspace {...props('workflow', 'd')} />))
  expect(screen.getByText('Workflow d')).toBeInTheDocument()
  expect(screen.queryByText('Messages c')).not.toBeInTheDocument()
  expect(mockLoad).toHaveBeenCalledTimes(3)
})

it('creates and selects a pending instance through the embedded controller without sending a message', async () => {
  const create = jest.fn().mockResolvedValue({ id: 'next' })
  const select = jest.fn()
  const refresh = jest.fn().mockResolvedValue(undefined)
  render(<RobotsWorkspace {...{ ...props('agent'), selectedInstanceId: 'a',
    searchParams: new ReadonlyURLSearchParams('artifact=true&help=true&instance=a'),
    createPlaceholderInstance: create, refreshRobots: refresh, handleNewInstanceCreated: select,
    setHasMessageBeenSent: jest.fn(),
  } as unknown as ComponentProps<typeof RobotsWorkspace>} />)
  await screen.findByText('Messages a')
  expect(create).not.toHaveBeenCalled()
  const start = mockMessages.mock.lastCall?.[0].startInstance as WorkspaceMessagesViewProps['startInstance']
  const live = () => true
  expect(await start?.(live)).toBe(true)
  expect(create).toHaveBeenCalledWith(live)
  expect(refresh).toHaveBeenCalledWith('site')
  expect(select).toHaveBeenCalledWith('next')
})

it('opens the admitted Help instance only after it is visible, without a second unbound composer', async () => {
  const refresh = jest.fn().mockResolvedValue(undefined), select = jest.fn(), create = jest.fn()
  const pane = (selected: string, pending: string | null, active: { id: string; site_id: string } | null) =>
    <RobotsWorkspace {...{ ...props('agent'), selectedInstanceId: selected, pendingInstanceId: pending,
      searchParams: new ReadonlyURLSearchParams(`artifact=true&help=true&helpScreen=canvasEditor&instance=${selected}`),
      activeRobotInstance: active, refreshRobots: refresh, handleNewInstanceCreated: select, createPlaceholderInstance: create,
    } as ComponentProps<typeof RobotsWorkspace>} />
  const view = render(pane('new', null, null))
  await screen.findByText('Messages new')
  expect(mockMessages.mock.lastCall![0].helpContextHint).toContain('choose Canvas selection')
  expect(refresh).not.toHaveBeenCalled()
  const admitted = mockMessages.mock.lastCall![0].onAssistantInstanceAdmitted
  act(() => admitted('admitted'))
  expect(select.mock.calls).toEqual([['admitted']])
  expect(refresh.mock.calls).toEqual([['site']])
  view.rerender(pane('new', 'admitted', null)) // App Router still reports the previous URL.
  expect(screen.getByRole('status')).toHaveTextContent('Opening conversation')
  view.rerender(pane('admitted', 'admitted', null)) // RLS list read has not returned the row.
  expect(screen.queryByText('Messages new')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading conversation' }))
  expect(refresh).toHaveBeenCalledTimes(2)
  for (const row of [{ id: 'neighbor', site_id: 'site' }, { id: 'admitted', site_id: 'another-site' }]) {
    view.rerender(pane('admitted', 'admitted', row))
    expect(screen.queryByText(/^Messages/)).not.toBeInTheDocument()
  }
  view.rerender(pane('admitted', null, { id: 'admitted', site_id: 'site' }))
  expect(screen.getByText('Messages admitted')).toBeVisible()
  expect(mockMessages.mock.lastCall![0].onAssistantInstanceAdmitted).toBeUndefined()
  expect(create).not.toHaveBeenCalled()
})

it('lists catalog tools for the originating Team screen, updates on permission changes, and never substitutes a manual mapping', async () => {
  mockCatalog = [{ name: 'new_tool', label: 'New team tool', actions: ['list'], relevantScreens: ['team'], screenPolicy: { screens: ['calendar', 'catalog'] } }]
  mockAllowed = ['robots', 'aiWorkspace', 'team', 'calendar', 'catalog']
  const view = () => <RobotsWorkspace {...{ ...props('agent'), searchParams: new ReadonlyURLSearchParams('artifact=true&help=true&helpScreen=team') }} />
  const { rerender } = render(view())
  await screen.findByText('Messages a')
  const actions = () => mockMessages.mock.lastCall?.[0].suggestedActions
  expect(actions()).toEqual([expect.objectContaining({ label: 'New team tool', tools: ['new_tool'] })])
  mockAllowed = ['robots', 'aiWorkspace', 'team', 'catalog']
  rerender(view()); expect(actions()).toEqual([])
  mockAllowed = ['robots', 'aiWorkspace', 'calendar', 'catalog']
  rerender(view()); expect(actions()).toEqual([])
  mockAllowed.push('team'); mockCatalog = [{ name: 'new_tool', relevantScreens: ['team'], actions: ['list'] }]
  rerender(view()); expect(actions()).toEqual([])
})