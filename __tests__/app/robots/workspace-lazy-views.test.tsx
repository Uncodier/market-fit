import { act, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { RobotsWorkspace } from '@/app/robots/robots-workspace'
import type { SimpleMessagesViewProps } from '@/app/components/simple-messages-view/types'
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
jest.mock('@/app/components/simple-messages-view', () => {
  mockLoad('messages')
  return { SimpleMessagesView: (props: SimpleMessagesViewProps) => { mockMessages(props); return <div>Messages {props.activeRobotInstance.id}</div> } }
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
    activeRobotInstance: { id: instanceId }, currentSite: { id: 'site' }, siteChangeKey: 0,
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
  const start = mockMessages.mock.lastCall?.[0].startInstance as SimpleMessagesViewProps['startInstance']
  const live = () => true
  expect(await start?.(live)).toBe(true)
  expect(create).toHaveBeenCalledWith(live)
  expect(refresh).toHaveBeenCalledWith('site')
  expect(select).toHaveBeenCalledWith('next')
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