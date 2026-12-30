import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { v4 as uuid } from 'uuid'
import type { ComponentProps } from 'react'
import { RobotsWorkspace } from '@/app/robots/robots-workspace'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'
import { useInstanceActions } from '@/app/robots/use-instance-actions'
import type { WorkspaceMessagesViewProps } from '@/app/components/simple-messages-view/types'
import type { McpCatalogTool } from '@/app/components/workflows/types'

const { ReadonlyURLSearchParams } = jest.requireActual<typeof import('next/navigation')>('next/navigation')
const mockLoad = jest.fn()
const mockMessages = jest.fn()
const mockSite = '18527517-909e-4dc0-87a0-7a77f1164f04'
const mockActor = '52c7ceb1-7500-45de-bcc3-09685850986b'
let mockAllowed: string[]
let mockCheckingAccess = false
let mockCatalog: McpCatalogTool[] = []
const mockPrepare = jest.fn()
jest.mock('@/lib/robots/create-pending-instance', () => ({ prepareHelpInstance: (...args: unknown[]) => mockPrepare(...args) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({
  isReady: !mockCheckingAccess, screenScopeStatus: mockCheckingAccess ? 'loading' : 'ready', verifiedWorkspaceLists: { siteId: mockSite, actorId: mockActor, isAdmin: false },
  canAccessNavKey: (key: string) => mockAllowed.includes(key),
}) }))
jest.mock('@/app/services/use-mcp-tool-catalog', () => ({ useMcpToolCatalog: (enabled: boolean) => ({
  catalog: enabled ? mockCatalog : [], loading: false, error: null, retry: jest.fn(),
}) }))
jest.mock('@/app/components/simple-messages-view/workspace-messages', () => {
  mockLoad('messages')
  return { WorkspaceMessagesView: (props: WorkspaceMessagesViewProps) => { mockMessages(props); return <div>Messages {props.activeRobotInstance?.id ?? 'new'}<input /></div> } }
})

jest.mock('@/app/components/workflows/workflow-panel', () => {
  mockLoad('workflow')
  return { WorkflowPanel: ({ activeInstanceId }: { activeInstanceId: string }) => <div>Workflow {activeInstanceId}</div> }
})
jest.mock('@/app/components/agents/imprenta-panel', () => {
  mockLoad('canvas')
  return { ImprentaPanel: ({ activeInstanceId }: { activeInstanceId: string }) => <div>Canvas {activeInstanceId}</div> }
})
jest.mock('@/app/components/skeletons/workflow-skeleton', () => ({ WorkflowSkeleton: () => <div>Loading workflow</div> }))
jest.mock('@/app/components/ui/responsive-tabs-list', () => ({ ResponsiveTabsList: () => null }))
jest.mock('@/app/robots/screen-metadata', () => ({ getScreenMetadata: jest.fn() }))
jest.mock('@/app/robots/requirement-runner-card', () => ({ RequirementRunnerCard: () => null }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 0 }) }))

function props(viewMode: 'imprenta' | 'workflow' | 'agent', instanceId = 'a') {
  return {
    viewMode, isCanvasMode: viewMode !== 'agent', workspaceTabs: [], hasBrowserContent: false,
    activeRobotInstance: { id: instanceId, site_id: mockSite }, selectedInstanceId: instanceId, currentSite: { id: mockSite }, siteChangeKey: 0,
    isMobile: false, searchParams: new ReadonlyURLSearchParams(),
  } as unknown as ComponentProps<typeof RobotsWorkspace>
}

let frame: HTMLIFrameElement
function markFrame(guide: string, origin?: string) {
  frame = document.createElement('iframe')
  frame.setAttribute('src', `/robots?instance=new&artifact=true&help=true&helpScreen=${guide}${origin ? `&originScreen=${origin}` : ''}`)
  Object.assign(frame.dataset, { robotsHelp: 'true', robotsActor: mockActor, robotsSite: mockSite, robotsSession: uuid() })
  document.body.appendChild(frame)
  jest.spyOn(window, 'frameElement', 'get').mockReturnValue(frame)
}

beforeEach(() => {
  mockCheckingAccess = false
  mockMessages.mockClear(); mockPrepare.mockReset(); mockCatalog = []
  mockAllowed = ['robots', 'aiWorkspace', 'canvases', 'orders']
})
afterEach(() => { frame?.remove(); jest.restoreAllMocks(); sessionStorage.clear(); localStorage.clear() })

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
  expect(screen.getByRole('status', { name: 'Loading messages' })).toBeInTheDocument()
  expect(screen.queryByText('Workflow b')).not.toBeInTheDocument()
  await screen.findByText('Messages c')
  expect(mockLoad.mock.calls).toEqual([['canvas'], ['workflow'], ['messages']])

  await act(async () => view.rerender(<RobotsWorkspace {...props('workflow', 'd')} />))
  expect(screen.getByText('Workflow d')).toBeInTheDocument()
  expect(screen.queryByText('Messages c')).not.toBeInTheDocument()
  expect(mockLoad).toHaveBeenCalledTimes(3)
})

it('prepares once before any composer; preserves the same child across list/status rerenders, until an explicit +', async () => {
  markFrame('canvasEditor')
  const id = uuid(), next = uuid()
  mockPrepare.mockResolvedValueOnce(id).mockResolvedValueOnce(next)
  const refresh = jest.fn().mockResolvedValue(undefined), select = jest.fn(), sent = jest.fn()
  const row = { id, site_id: mockSite, status: 'pending' }
  const pane = (selected: string, active: typeof row | null) => <StrictMode>
    <RobotsWorkspace {...{ ...props('agent'), selectedInstanceId: selected,
      searchParams: new ReadonlyURLSearchParams(`artifact=true&help=true&helpScreen=canvasEditor&instance=${selected}`),
      activeRobotInstance: active, refreshRobots: refresh, handleNewInstanceCreated: select, setHasMessageBeenSent: sent,
    } as ComponentProps<typeof RobotsWorkspace>} /></StrictMode>
  mockCheckingAccess = true
  const view = render(pane('new', null))
  const skeleton = () => screen.getByRole('status', { name: 'Loading messages' })
  expect(skeleton()).toHaveTextContent('')
  expect(mockPrepare).not.toHaveBeenCalled()
  mockCheckingAccess = false
  view.rerender(pane('new', null))
  expect(skeleton()).toBeVisible()
  await waitFor(() => expect(select.mock.calls).toEqual([[id]]))
  expect(mockPrepare).toHaveBeenCalledTimes(1)
  expect(mockMessages).not.toHaveBeenCalled() // No unbound draft while URL/list settle.
  view.rerender(pane('new', row))
  expect(skeleton()).toBeVisible()
  expect(mockMessages).not.toHaveBeenCalled()
  view.rerender(pane(id, null))
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading conversation' }))
  expect(refresh).toHaveBeenCalledTimes(2)
  for (const denied of [{ ...row, id: uuid() }, { ...row, site_id: uuid() }]) {
    view.rerender(pane(id, denied)); expect(mockMessages).not.toHaveBeenCalled()
  }
  view.rerender(pane(id, row))
  const composer = await screen.findByRole('textbox')
  expect(mockMessages.mock.lastCall![0].activeRobotInstance).toBe(row)
  expect(mockMessages.mock.lastCall![0].hostScreen.key).toBe('canvasEditor')
  expect(mockMessages.mock.lastCall![0].helpContextHint).toContain('saved Canvas and selection')
  expect(mockMessages.mock.lastCall![0].helpContextHint).toContain('sends clip audio to Azure')
  expect(mockMessages.mock.lastCall![0].helpContextHint).toContain('0.1 credits per started 30 seconds')
  expect(mockMessages.mock.lastCall![0].className).toContain('inset-0')
  expect(sent).not.toHaveBeenCalled()
  for (const status of ['running', 'completed', 'running', 'completed']) {
    view.rerender(pane(id, { ...row, status }))
    expect(screen.getByRole('textbox')).toBe(composer)
    expect(mockMessages.mock.lastCall![0].activeRobotInstance.id).toBe(id)
    expect(mockMessages.mock.lastCall![0].onNewInstanceCreated).toBeUndefined()
  }
  expect(select).toHaveBeenCalledTimes(1)
  const start = mockMessages.mock.lastCall![0].startInstance as NonNullable<WorkspaceMessagesViewProps['startInstance']>
  await act(async () => expect(await Promise.all([start(() => true), start(() => true)])).toEqual([true, false]))
  expect(screen.queryByRole('textbox')).toBeNull() // No send can slip through to the previous ID during navigation.
  expect(await start(() => true)).toBe(false) // The router has still not committed the next ID.
  expect(select.mock.calls).toEqual([[id], [next]])
  expect(mockPrepare).toHaveBeenCalledTimes(2)
  view.rerender(pane(next, { ...row, id: next }))
  expect(screen.getByRole('textbox')).not.toBe(composer)
  expect(await start(() => true)).toBe(false)
})

it('reopens the same conversation across iframe lifetimes, including after +, without changing the iframe URL', async () => {
  const select = jest.fn(), refresh = jest.fn(), resource = uuid(), other = uuid()
  const requests: { id: string; insert: boolean }[] = []
  mockPrepare.mockImplementation(async (_site, _actor, current, locate) => {
    if (!current()) return null
    const entry = locate(); if (!entry) return null
    requests.push(entry); return entry.id
  })
  const embed = (key: string) => <EmbeddedRobotsApp screen="canvasEditor" owner={{ siteId: mockSite, actorId: mockActor }}
    session={uuid()} conversationKey={key} />
  const parent = render(embed(resource))
  jest.spyOn(window, 'frameElement', 'get').mockImplementation(() => document.querySelector('iframe'))
  const page = (target: string) => <StrictMode><RobotsWorkspace {...{ ...props('agent', target), handleNewInstanceCreated: select,
    refreshRobots: refresh, searchParams: new ReadonlyURLSearchParams(`artifact=true&help=true&helpScreen=canvasEditor&instance=${target}`),
  }} /></StrictMode>
  const child = render(page('new'))
  await screen.findByRole('textbox')
  expect(requests).toEqual([])
  expect(select).not.toHaveBeenCalled()
  const draft = mockMessages.mock.lastCall![0] as WorkspaceMessagesViewProps
  await act(async () => {
    const id = await draft.createCanvasInstance!()
    expect(select).not.toHaveBeenCalled()
    draft.onNewInstanceCreated!(id!)
  })
  await waitFor(() => expect(select).toHaveBeenCalledTimes(1))
  const first = requests[0].id
  expect(requests[0].insert).toBe(true)
  expect(mockPrepare.mock.lastCall![4]).toEqual({ screen: 'canvasEditor', resource })
  expect(screen.getByTitle('Robots conversation').outerHTML).not.toContain(resource)
  child.rerender(page(first))
  await screen.findByRole('textbox')
  const start = mockMessages.mock.lastCall![0].startInstance as NonNullable<WorkspaceMessagesViewProps['startInstance']>
  await act(async () => expect(await start(() => true)).toBe(true))
  const next = requests[1].id
  expect(next).not.toBe(first)
  child.unmount()
  parent.rerender(embed(other))
  const different = render(page('new'))
  await screen.findByRole('textbox')
  expect(requests).toHaveLength(2)
  await act(async () => { await mockMessages.mock.lastCall![0].startInstance(() => true) })
  await waitFor(() => expect(select).toHaveBeenCalledTimes(3))
  expect(requests[2].id).not.toBe(next)
  different.unmount()
  parent.rerender(embed(resource))
  render(page('new'))
  await waitFor(() => expect(select).toHaveBeenLastCalledWith(next))
  expect(requests.map(r => r.insert)).toEqual([true,true,true,false])
  expect(sessionStorage.length).toBe(0)
})

it('offers retry or an explicit new instance instead of silently replacing an unavailable resource conversation', async () => {
  markFrame('canvasEditor')
  const resource = uuid()
  Object.assign(frame, { helpConversationKey: resource })
  localStorage.setItem(`robots:help-resource:v1:${JSON.stringify([mockActor, mockSite, 'canvasEditor', resource])}`, JSON.stringify({id:uuid()}))
  const select = jest.fn(), refresh = jest.fn()
  const inserts: boolean[] = []
  mockPrepare.mockImplementation(async (_site, _actor, _current, locate) => {
    const {id, insert} = locate(); inserts.push(insert)
    return inserts.length === 3 ? id : null
  })
  render(<RobotsWorkspace {...{ ...props('agent'), handleNewInstanceCreated: select, refreshRobots: refresh,
    searchParams: new ReadonlyURLSearchParams('artifact=true&help=true&helpScreen=canvasEditor&instance=new'),
  }} />)
  fireEvent.click(await screen.findByRole('button', {name:'Retry loading conversation'}))
  const plus = await screen.findByRole('button', {name:'New instance'})
  expect(inserts).toEqual([false,false]); expect(select).not.toHaveBeenCalled()
  fireEvent.click(plus)
  await waitFor(() => expect(select).toHaveBeenCalledTimes(1))
  expect(inserts).toEqual([false,false,true])
})

it('reconnects the Canvas pane to an explicit Robots link without replaying creation or following the URL', async () => {
  markFrame('canvasEditor')
  const resource = uuid(), stale = uuid(), existing = uuid(), select = jest.fn()
  Object.assign(frame, { helpConversationKey: resource })
  const key = `robots:help-resource:v1:${JSON.stringify([mockActor, mockSite, 'canvasEditor', resource])}`
  localStorage.setItem(key, JSON.stringify({ id: stale }))
  const requests: { id: string; insert: boolean }[] = []
  mockPrepare.mockImplementation(async (_site, _actor, _current, locate) => {
    const request = locate(); requests.push(request)
    return request.id === existing ? existing : null
  })
  render(<RobotsWorkspace {...{ ...props('agent', 'new'), handleNewInstanceCreated: select, refreshRobots: jest.fn(),
    searchParams: new ReadonlyURLSearchParams('artifact=true&help=true&helpScreen=canvasEditor&instance=new'),
  }} />)
  const input = await screen.findByLabelText('Robots link or instance ID')
  const reconnect = screen.getByRole('button', { name: 'Reconnect conversation' })
  fireEvent.change(input, { target: { value: `https://other.example/robots?instance=${existing}` } })
  fireEvent.click(reconnect)
  expect(requests).toEqual([{ id: stale, insert: false }])
  expect(select).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: `${window.location.origin}/robots?instance=${existing}&name=Example` } })
  fireEvent.click(reconnect)
  await waitFor(() => expect(select.mock.calls).toEqual([[existing]]))
  expect(requests).toEqual([{ id: stale, insert: false }, { id: existing, insert: false }])
  expect(localStorage.getItem(key)).toBe(JSON.stringify({ id: existing }))
  expect(mockMessages).not.toHaveBeenCalled()
})

it('offers the last confirmed Canvas conversation after a lost replacement without switching automatically', async () => {
  markFrame('canvasEditor')
  const resource = uuid(), pending = uuid(), previousId = uuid(), select = jest.fn()
  Object.assign(frame, { helpConversationKey: resource })
  const key = `robots:help-resource:v1:${JSON.stringify([mockActor, mockSite, 'canvasEditor', resource])}`
  localStorage.setItem(key, JSON.stringify({ id: pending, pending: true, previousId }))
  mockPrepare.mockImplementation(async (_site, _actor, _current, locate) => {
    const request = locate()
    return !request.insert && request.id === previousId ? previousId : null
  })
  render(<RobotsWorkspace {...{ ...props('agent', 'new'), handleNewInstanceCreated: select, refreshRobots: jest.fn(),
    searchParams: new ReadonlyURLSearchParams('artifact=true&help=true&helpScreen=canvasEditor&instance=new'),
  }} />)
  const previous = await screen.findByRole('button', { name: 'Reconnect previous conversation' })
  expect(select).not.toHaveBeenCalled()
  fireEvent.click(previous)
  await waitFor(() => expect(select.mock.calls).toEqual([[previousId]]))
  expect(localStorage.getItem(key)).toBe(JSON.stringify({ id: previousId }))
})

it('lists catalog tools for the originating Team screen, updates on permission changes, and never substitutes a manual mapping', async () => {
  markFrame('team')
  const id = uuid()
  mockCatalog = [{ name: 'new_tool', label: 'New team tool', actions: ['list'], relevantScreens: ['team'], screenPolicy: { screens: ['calendar', 'catalog'] } }]
  mockAllowed = ['robots', 'aiWorkspace', 'team', 'calendar', 'catalog']
  const view = () => <RobotsWorkspace {...{ ...props('agent', id), searchParams: new ReadonlyURLSearchParams(`artifact=true&help=true&helpScreen=team&instance=${id}`) }} />
  const { rerender } = render(view())
  await screen.findByText(`Messages ${id}`)
  const actions = () => mockMessages.mock.lastCall?.[0].suggestedActions
  expect(actions()).toEqual([expect.objectContaining({ label: 'New team tool', tools: ['new_tool'] })])
  mockAllowed = ['robots', 'aiWorkspace', 'team', 'catalog']
  rerender(view()); expect(actions()).toEqual([])
  mockAllowed = ['robots', 'aiWorkspace', 'calendar', 'catalog']
  rerender(view()); expect(screen.queryByRole('textbox')).toBeNull()
  mockAllowed.push('team'); mockCatalog = [{ name: 'new_tool', relevantScreens: ['team'], actions: ['list'] }]
  rerender(view()); expect(actions()).toEqual([])
})

it.each(['top-level', 'marker', 'actor', 'site', 'scope', 'session', 'foreign src', 'changed guide', 'unknown guide',
  'robots', 'aiWorkspace', 'orders', 'demo'])('never allocates or shows a composer for a %s mismatch', async mode => {
  if (mode !== 'top-level') markFrame(mode === 'unknown guide' ? 'unreviewed' : 'orders')
  if (mode === 'marker') delete frame.dataset.robotsHelp
  if (mode === 'actor') frame.dataset.robotsActor = uuid()
  if (mode === 'site') frame.dataset.robotsSite = uuid()
  if (mode === 'session') frame.dataset.robotsSession = 'not-a-session'
  if (mode === 'foreign src') frame.src = `https://other.example${frame.getAttribute('src')}`
  if (['robots','aiWorkspace','orders'].includes(mode)) mockAllowed = mockAllowed.filter(key => key !== mode)
  if (mode === 'demo') localStorage.setItem('currentSiteId', 'demo-acme')
  const guide = mode === 'changed guide' ? 'campaigns' : mode === 'unknown guide' ? 'unreviewed' : 'orders'
  try {
    render(<RobotsWorkspace {...{ ...props('agent'), ...(mode === 'scope' && { currentSite: { id: uuid() } }),
      searchParams: new ReadonlyURLSearchParams(`help=true&artifact=true&helpScreen=${guide}&instance=new`),
    } as ComponentProps<typeof RobotsWorkspace>} />)
    await act(async () => {})
    expect(screen.queryByRole('textbox')).toBeNull(); expect(mockPrepare).not.toHaveBeenCalled()
  } finally { localStorage.removeItem('currentSiteId') }
})

it('retires stale preparation before publishing an instance after losing screen access', async () => {
  markFrame('orders', 'orders.detail')
  const id = uuid(), select = jest.fn(), refresh = jest.fn()
  let finish!: (id: string) => void
  mockPrepare.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const page = () => <RobotsWorkspace {...{ ...props('agent'), handleNewInstanceCreated: select, refreshRobots: refresh,
    searchParams: new ReadonlyURLSearchParams('help=true&artifact=true&helpScreen=orders&originScreen=orders.detail&instance=new'),
  }} />
  const view = render(page()); await waitFor(() => expect(mockPrepare).toHaveBeenCalledTimes(1))
  const live = mockPrepare.mock.lastCall![2]
  expect(live()).toBe(true)
  mockAllowed = ['robots', 'aiWorkspace']; view.rerender(page())
  expect(live()).toBe(false)
  await act(async () => finish(id)); expect(select).not.toHaveBeenCalled(); expect(refresh).not.toHaveBeenCalled()
  expect(mockMessages).not.toHaveBeenCalled()
})

it('replaces only the iframe selection once before enabling the first send; retains guide/origin and no post-send handoff', async () => {
  const select = jest.fn(), pending = jest.fn(), convert = jest.fn(), replace = jest.fn(), id = uuid()
  const tabsContainerRef = { current: null }, router = { replace, push: jest.fn() }
  markFrame('orders', 'orders.detail'); mockPrepare.mockResolvedValue(id)
  function Page({ target }: { target: string }) {
    const search = `instance=${target}&artifact=true&help=true&helpScreen=orders&originScreen=orders.detail`
    const base = { ...props('agent', target), searchParams: new ReadonlyURLSearchParams(search), router,
      tabInstances: [], tabsContainerRef, setContainerWidth: jest.fn(), setMaxVisibleTabs: jest.fn(),
      setLocalSelectedInstanceId: select, setPendingInstanceId: pending, setShouldAutoConvertTab: convert,
      refreshRobots: jest.fn().mockResolvedValue(undefined),
    } as unknown as ComponentProps<typeof RobotsWorkspace>
    const actions = useInstanceActions(base)
    return <RobotsWorkspace {...base} handleNewInstanceCreated={actions.handleNewInstanceCreated} />
  }
  const parentUrl = window.location.href, frameUrl = frame.src
  const view = render(<Page target="new" />)
  await waitFor(() => expect(replace).toHaveBeenCalledWith(
    `/robots?instance=${id}&artifact=true&help=true&helpScreen=orders&originScreen=orders.detail`, { scroll: false }))
  expect(mockPrepare.mock.lastCall![4]).toEqual({ screen: 'orders.detail' })
  expect(screen.queryByRole('textbox')).toBeNull()
  view.rerender(<Page target={id} />)
  expect(await screen.findByRole('textbox')).toBeVisible()
  expect(mockMessages.mock.lastCall![0].hostScreen).toEqual({ key: 'orders.detail', title: 'Order detail' })
  expect(mockMessages.mock.lastCall![0].onNewInstanceCreated).toBeUndefined()
  expect(parentUrl).toBe(window.location.href); expect(frame.src).toBe(frameUrl)
  expect(select.mock.calls).toEqual([[id]]); expect(replace).toHaveBeenCalledTimes(1)
  expect(pending).not.toHaveBeenCalled(); expect(convert).not.toHaveBeenCalled(); expect(router.push).not.toHaveBeenCalled()
})