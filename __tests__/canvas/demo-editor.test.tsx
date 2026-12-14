import { HelpButton } from '@/app/components/ui/help-button'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TextEncoder } from 'node:util'
import { randomUUID } from 'node:crypto'
import { useRouter } from 'next/navigation'
import CanvasDetail from '@/app/canvas/[canvasId]/page'
import { demoCanvases } from '@/app/canvas/demo/fixtures'
import { insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { shelfDragType } from '@/app/components/canvas/editor/shelf-drag'
import { loadFrameAssets, loadFrameAssetPlans } from '@/lib/canvas/frame-assets'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'
import { EditorPageShell } from './editor-page-shell'

const demo = 'demo-saas-en-123', liveSite = '10000000-0000-4000-8000-000000000001'
const actor = '10000000-0000-4000-8000-000000000002'
const item = demoCanvases(demo)[0]
let mockSite = demo
const push = jest.fn()
const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: jest.fn(), close: jest.fn() }

jest.mock('next/dynamic', () => ({ __esModule: true, default: (load: () => Promise<React.ComponentType>) => {
  const React = jest.requireActual<typeof import('react')>('react')
  const Editor = React.lazy(async () => ({ default: await load() }))
  return (props: object) => <React.Suspense fallback={null}><Editor {...props} /></React.Suspense>
} }))
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: mockSite } }) }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor, siteId: liveSite }) }))
jest.mock('@/app/canvas/use-canvas-features', () => ({ useCanvasFeatures: () => ({ editor: false, media: true }) }))
jest.mock('@/lib/canvas/frame-assets', () => ({ ...jest.requireActual('@/lib/canvas/frame-assets'), loadFrameAssets: jest.fn(), loadFrameAssetPlans: jest.fn() }))
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: jest.fn() }))
jest.mock('@/app/components/screen-assistant/CanvasScreenWithAssistant', () => ({ CanvasScreenWithAssistant: () => { throw Error('Mounted live assistant') } }))

const route = async (canvasId = item.id, version?: string) => <EditorPageShell canvasId={canvasId} version={version}>
  {await CanvasDetail({ params: Promise.resolve({ canvasId }), searchParams: Promise.resolve({ version }) })}
</EditorPageShell>
const button = (name: string) => screen.getByRole('button', { name })
function frameReady(title: string) {
  const frame = screen.getByTitle<HTMLIFrameElement>(title)
  const token = /data-session="([0-9a-f]+)"/.exec(frame.srcdoc)![1]
  port.onmessage!({ data: [token, 'ready'] })
  expect(port.postMessage).toHaveBeenCalled()
}

beforeAll(() => {
  Object.assign(globalThis, { TextEncoder, MessageChannel: class { port1 = port; port2 = { close: jest.fn() } } })
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID })
})
beforeEach(() => {
  mockSite = demo; sessionStorage.clear(); jest.clearAllMocks()
  jest.mocked(useRouter).mockReturnValue({ ...useRouter(), push })
})
afterEach(() => {
  expect(useCanvasTransport).not.toHaveBeenCalled()
  expect(loadFrameAssets).not.toHaveBeenCalled()
  expect(loadFrameAssetPlans).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

test('shared demo editor edits and saves locally, projects design/preview frames and navigates revisions', async () => {
  const liveSlot = `canvas:editor:operation:${actor}:${liveSite}:${item.id}`
  sessionStorage.setItem(liveSlot, randomUUID())
  const view = render(await route())
  expect(await screen.findByRole('region', { name: 'Timeline' })).toBeInTheDocument()
  const topbar = within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
  expect(topbar.getByRole('link', { name: 'Canvas' })).toHaveAttribute('href', '/canvas')
  expect(topbar.getByRole('heading', { level: 1, name: item.title })).toHaveAttribute('aria-current', 'page')
  expect(topbar.getByRole('status')).toHaveTextContent(`Saved v${item.head_version}`)
  expect(within(screen.getByRole('region', { name: 'Canvas editor' })).queryByRole('heading', { name: item.title })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Close editor' })).not.toBeInTheDocument()
  frameReady('Canvas design stage')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Preview'}),{button:0}); frameReady('Canvas isolated preview (authored scripts disabled)')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  const source = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'HTML source' })
  const edited = insertCanvasLayer(parseCanvasDocument(source.value), { kind: 'video', id: 'demo-clip', assetId: randomUUID() })
  fireEvent.change(source, { target: { value: edited } }); fireEvent.blur(source)
  expect(topbar.getByRole('status')).toHaveTextContent('Unsaved')
  fireEvent.click(button('Save now'))
  await waitFor(() => expect(topbar.getByRole('status')).toHaveTextContent(`Saved v${item.head_version + 1}`))
  expect(sessionStorage.getItem(liveSlot)).not.toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Design'}),{button:0}); frameReady('Canvas design stage')
  const timeline = within(screen.getByRole('region', { name: 'Timeline' }))
  const video = timeline.getByRole('button', { name: 'Video', pressed: false })
  fireEvent.click(video); expect(video).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(within(timeline.getByRole('group', { name: 'Actions for Video' })).getByRole('button', { name: 'Inspect layer' }))
  expect(screen.getByLabelText('Layer name')).toHaveValue('Video')
  expect(screen.queryByLabelText('Media references')).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Versions'}),{button:0})
  const versions = within(await screen.findByRole('table', { name: 'Saved versions' }))
  expect(versions.getByRole('columnheader', { name: 'Version' })).toBeVisible()
  const compare = await versions.findByRole('button', { name: `Compare v${item.head_version}`, pressed: false })
  fireEvent.click(compare)
  expect(compare).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(await screen.findByRole('button', { name: `View immutable v${item.head_version}` }))
  expect(push).toHaveBeenCalledWith(`/canvas/${item.id}?version=${item.head_version}`)
  view.rerender(await route(item.id, String(item.head_version)))
  expect(await topbar.findByText('Immutable revision')).toBeInTheDocument()
  expect(topbar.getByRole('status')).toHaveTextContent(`Saved v${item.head_version}`)
  expect(screen.queryByRole('button', { name: 'Close editor' })).not.toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('region', { name: 'Canvas editor' })).getByRole('button', { name: 'Edit latest' }))
  expect(push).toHaveBeenLastCalledWith(`/canvas/${item.id}`)
}, 15000)

test('bundled art inserts at the playhead, projects in both frames and survives a local revision', async () => {
  const view = render(await route())
  fireEvent.mouseDown(await screen.findByRole('tab',{name:'Assets'}),{button:0})
  expect(screen.getByRole('button', { name: 'Add asset' })).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Find assets'), { target: { value: 'spark' } })
  expect(screen.queryByRole('button', { name: 'Orbit badge' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Playhead (ms)'), { target: { value: 1250 } })
  const card = button('Studio spark'), path = card.querySelector('path')!.getAttribute('d')
  fireEvent.click(card); fireEvent.click(button('Insert at playhead'))
  const timeline = within(screen.getByRole('region', { name: 'Timeline' }))
  expect(timeline.getByRole('button', { name: 'Studio spark', pressed: true })).toBeVisible()
  const still = new DOMParser().parseFromString(timeline.getByTitle<HTMLIFrameElement>('Studio spark preview').srcdoc, 'text/html')
  expect(still.querySelector(`svg path[d="${path}"]`)).not.toBeNull()
  function expectArtwork(title: string) {
    frameReady(title)
    const frame = screen.getByTitle<HTMLIFrameElement>(title)
    const doc = new DOMParser().parseFromString(frame.srcdoc, 'text/html')
    expect(doc.querySelector(`[data-cv-l] svg path[d="${path}"]`)).not.toBeNull()
  }
  expectArtwork('Canvas design stage')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Preview'}),{button:0}); expectArtwork('Canvas isolated preview (authored scripts disabled)')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  const draft = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'HTML source' })).value
  fireEvent.click(button('Save now'))
  expect(await screen.findByText(`Saved v${item.head_version + 1}`)).toBeInTheDocument()
  view.unmount()
  render(await route(item.id, String(item.head_version + 1)))
  await screen.findByText('Immutable revision')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Assets'}),{button:0})
  const readOnlyCard = within(screen.getByRole('region', { name: 'Asset library' })).getByRole('button', { name: 'Studio spark' })
  expect(readOnlyCard).toHaveAttribute('draggable','false')
  fireEvent.click(readOnlyCard); fireEvent.doubleClick(readOnlyCard)
  expect(screen.queryByRole('button', { name: 'Insert at playhead' })).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  const source = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'HTML source' })
  expect(source.value).toBe(draft) // Including the inserted layer's generated ID.
  const matches = parseCanvasDocument(source.value).layers.filter(l => l.name === 'Studio spark')
  expect(matches).toHaveLength(1)
  expect(matches[0]).toMatchObject({ kind: 'svg', inMs: 1250 })
  expect(matches[0].attrs['data-asset-id']).toBeUndefined()
})

test('Open studio week accepts a bundled artwork drop as one local, undoable layer', async () => {
  mockSite = 'demo-habituall'
  const [canvas] = demoCanvases(mockSite)
  render(await route(canvas.id))
  const shelf = within(await screen.findByRole('region', { name: 'Asset library' }))
  const art = shelf.getByRole('button', { name: 'Studio spark' })
  expect(art).toHaveAttribute('draggable','true')
  const stored = new Map<string,string>()
  const dataTransfer = {setData:(k:string,v:string)=>stored.set(k,v),getData:(k:string)=>stored.get(k)??'',get types(){return [...stored.keys()]}}
  fireEvent.change(screen.getByLabelText('Playhead (ms)'),{target:{value:'1700'}})
  fireEvent.dragStart(art,{dataTransfer})
  expect(dataTransfer.types).toEqual([shelfDragType]); expect(dataTransfer.getData(shelfDragType)).toMatch(/^[\da-f-]{36}$/i)
  const surface = screen.getByRole('region',{name:'Drop on composition'})
  jest.spyOn(surface,'getBoundingClientRect').mockReturnValue({left:100,top:50,width:768,height:432} as DOMRect)
  const event = new MouseEvent('drop',{bubbles:true,cancelable:true,clientX:260,clientY:130})
  Object.defineProperty(event,'dataTransfer',{value:dataTransfer}); fireEvent(surface,event)
  const timeline = within(screen.getByRole('region',{name:'Timeline'}))
  expect(timeline.getByRole('button',{name:'Studio spark',pressed:true})).toBeVisible()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  const source = await screen.findByRole<HTMLTextAreaElement>('textbox',{name:'HTML source'})
  const layers = parseCanvasDocument(source.value).layers.filter(layer=>layer.name==='Studio spark')
  expect(layers).toHaveLength(1); expect(layers[0]).toMatchObject({kind:'svg',x:400,y:200,inMs:1700})
  expect(layers[0].attrs['data-asset-id']).toBeUndefined()
  fireEvent.click(button('Undo edit'))
  expect(timeline.queryByRole('button',{name:'Studio spark'})).toBeNull(); expect(button('Undo edit')).toBeDisabled()
})

test('a narrow demo in Strict Mode offers the Robots preview without requiring a layer click', async () => {
  const view = render(<StrictMode><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>{await route()}</WorkspaceWithAssistant></StrictMode>)
  await screen.findByRole('region', { name: 'Timeline' })
  expect(view.container.querySelector('[data-screen-assistant-ready]')).not.toBeNull()
  const toggle = await screen.findByRole('button', { name: 'Help' })
  expect(screen.queryByRole('dialog', { name: 'Robots assistant' })).toBeNull()
  fireEvent.click(toggle)
  const rail = screen.getByRole('dialog', { name: 'Robots assistant' })
  const pane = within(rail)
  expect(rail.querySelector('header')).toBeNull()
  const log = pane.getByRole('log', { name: 'Demo Robots conversation' })
  const shortcuts = pane.getByRole('region', { name: 'Quick start' })
  expect(log).toBeVisible()
  expect(log).not.toHaveClass('pt-12')
  expect(log).not.toContainElement(shortcuts)
  expect(pane.getByLabelText('Demo assistant message').closest('.chat-input-container')).toContainElement(shortcuts)
  const tabs = within(shortcuts).getByRole('tablist', { name: 'Quick start categories' })
  const actionsTab = within(tabs).getByRole('tab', { name: 'Quick actions' })
  const faqTab = within(tabs).getByRole('tab', { name: 'FAQ' })
  expect(actionsTab).toHaveAttribute('aria-selected', 'true')
  expect(tabs.querySelector('svg')).toBeNull()
  expect(pane.queryByRole('button', { name: 'Adjust selected layer spacing' })).toBeNull()
  expect(pane.queryByRole('button', { name: 'Use bundled artwork' })).toBeNull()
  fireEvent.click(pane.getByRole('button', { name: /Draft an opening title/ }))
  const titlePrompt = (pane.getByLabelText('Demo assistant message') as HTMLTextAreaElement).value
  expect(titlePrompt).toContain('Do not change the Canvas')
  expect(pane.getByLabelText('Demo assistant message')).toBeDisabled()
  expect(pane.getByRole('button', { name: 'Send' })).toBeDisabled()
  fireEvent.keyDown(faqTab, { key: 'Enter' })
  expect(faqTab).toHaveAttribute('aria-selected', 'true')
  expect(within(pane.getByRole('tabpanel', { name: 'FAQ' })).getAllByRole('button')).toHaveLength(4)
  expect(pane.queryByRole('button', { name: /Draft an opening title/ })).toBeNull()
  const helper = pane.getByRole('button', { name: 'Use bundled artwork' })
  fireEvent.click(helper)
  const guide = screen.getByRole('dialog', { name: 'Use bundled artwork' })
  expect(within(guide).getByText(/Workspace files in this demo are preview only/)).toBeVisible()
  fireEvent.click(within(guide).getByRole('button', { name: 'Close guide' }))
  expect(screen.queryByRole('dialog', { name: 'Use bundled artwork' })).toBeNull()
  fireEvent.keyDown(actionsTab, { key: 'Enter' })
  expect(pane.getByRole('button', { name: /Draft an opening title/ })).toHaveAttribute('aria-pressed', 'true')
  expect(pane.getByLabelText('Demo assistant message')).toHaveValue(titlePrompt)
  const fresh = pane.getByRole('button', { name: 'New demo conversation' })
  expect(fresh).toHaveClass('right-1')
  fireEvent.click(fresh)
  expect(pane.getByLabelText('Demo assistant message')).toHaveValue('')
  const close = pane.getByRole('button', { name: 'Close assistant' })
  expect(close).toHaveClass('left-1')
  fireEvent.click(close)
  expect(button('Help')).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Assistant' })).toBeNull()
})

test('known demo misses stay local; neither a fixture ID nor a demo-like site name bypasses the live gate', async () => {
  const view = render(await route(randomUUID()))
  expect(await screen.findByRole('alert')).toHaveTextContent('Canvas unavailable')
  expect(screen.queryByRole('button', { name: 'Assistant' })).toBeNull()
  fireEvent.click(button('Back to Canvas')); expect(push).toHaveBeenCalledWith('/canvas')
  for (mockSite of [liveSite, 'demo-not-registered']) {
    view.rerender(await route())
    expect(screen.getByText('Canvas is not available in this workspace.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Canvas editor')).toBeNull()
  }
})