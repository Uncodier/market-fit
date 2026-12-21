import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { usePathname, useSearchParams } from 'next/navigation'
import { bindCanvasChat, type CanvasChatFrame, type CanvasHint } from '@/app/robots/canvas-chat-context'
import { CanvasEditorScreen } from '@/app/canvas/CanvasEditorScreen'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { HelpButton } from '@/app/components/ui/help-button'
import { ScreenAccessProvider } from '@/app/context/ScreenAccessContext'
import type { CanvasSnapshot } from '@/lib/canvas/contracts'
import { createCanvasStarter } from '@/lib/canvas/starter'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'

const actor = '10000000-0000-4000-8000-000000000001', site = '10000000-0000-4000-8000-000000000002'
const canvasId = '10000000-0000-4000-8000-000000000003', version = 4
const html = createCanvasStarter({ title: 'Private composition' })
const snapshot: CanvasSnapshot = { id: canvasId, version, head_version: 5, html, bytes: html.length, title: 'Private composition',
  sha256: '0'.repeat(64), runtime_version: '1', width: 1920, height: 1080, duration_ms: 5000, archived_at: null,
  permissions: { edit: false, restore: false, create: false, delete: false } }
const editorSrc = '/robots?instance=new&artifact=true&help=true&helpScreen=canvasEditor'
const readScope = (assistant: boolean) => parseWorkspaceScreenScope({ actor_id: actor, site_id: site,
  role: 'marketing', blocked_screens: [], location_restricted: false, canvas_features: { editor: true, assistant, media: false },
}, actor, site)
const mockScope = { actor, siteId: site, retry: jest.fn(), read: readScope(true) }
const mockTransport = { getCanvas: jest.fn() }
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => mockTransport }))
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: mockScope.siteId } }) }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => mockScope }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))
// Keep the real lazy page/editor handle, timeline, selection and assistant. No media, frame or service I/O.
jest.mock('next/dynamic', () => ({ __esModule: true, default: (load: () => Promise<React.ComponentType>) => {
  const React = jest.requireActual<typeof import('react')>('react')
  const Editor = React.lazy(async () => ({ default: await load() }))
  return (props: object) => <React.Suspense fallback={null}><Editor {...props} /></React.Suspense>
} }))
jest.mock('@/app/components/canvas/CanvasMediaBin', () => ({ CanvasMediaBin: () => null }))
jest.mock('@/app/components/canvas/CanvasFrame', () => ({ CanvasFrame: () => null }))

function EditorPage() {
  return <ScreenAccessProvider><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>
    <CanvasEditorScreen canvasId={canvasId} version={version} />
  </WorkspaceWithAssistant></ScreenAccessProvider>
}
const button = (name: string) => screen.getByRole('button', { name })
const frame = () => screen.getByTitle<CanvasChatFrame>('Robots conversation')

beforeAll(() => {
  Object.assign(globalThis, { TextEncoder })
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID })
})
beforeEach(() => {
  jest.clearAllMocks()
  sessionStorage.clear()
  mockScope.read = readScope(true)
  jest.mocked(usePathname).mockReturnValue(`/canvas/${canvasId}`)
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(`version=${version}`) as ReturnType<typeof useSearchParams>)
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1200, top: 64 } as DOMRect)
})
afterEach(() => jest.restoreAllMocks())

test('picking a layer preserves the ordinary chat draft; submitting checks the exact immutable revision', async () => {
  const load = Promise.withResolvers<CanvasSnapshot>(), verify = Promise.withResolvers<CanvasSnapshot>()
  mockTransport.getCanvas.mockReturnValueOnce(load.promise).mockReturnValueOnce(verify.promise).mockResolvedValue(snapshot)
  render(<EditorPage />)
  fireEvent.click(button('Help'))
  const ordinary = frame(), doc = ordinary.contentDocument!
  doc.write('<textarea aria-label="Unsent Ask"></textarea>')
  const draft = doc.querySelector('textarea')!
  fireEvent.change(draft, { target: { value: 'Ask about this composition' } })
  await act(async () => { load.resolve(snapshot) })
  fireEvent.click(await screen.findByRole('button', { name: 'Clip: Headline' }))
  fireEvent.change(screen.getByLabelText('Playhead (ms)'), { target: { value: '1250' } })
  expect(ordinary).toHaveAttribute('src', editorSrc)
  expect(button('Using selection: Headline')).toHaveAttribute('aria-pressed', 'true')
  expect(mockTransport.getCanvas).toHaveBeenCalledTimes(1)
  const host = bindCanvasChat(ordinary, () => true, true)
  let result!: Promise<CanvasHint | undefined>
  await act(async () => { result = host.prepare() })
  await waitFor(() => expect(mockTransport.getCanvas).toHaveBeenLastCalledWith(canvasId, version))
  await act(async () => { verify.resolve(snapshot) })
  const hint = await result
  expect(hint).toEqual({ canvas_id: canvasId, version, read_only: true, selection: [{ kind: 'layer', id: 'headline' }], playhead_ms: 1250 })
  expect(host.current(hint)).toBe(true)
  fireEvent.click(button('Using selection: Headline'))
  let omitted: CanvasHint | undefined
  await act(async () => { omitted = await bindCanvasChat(ordinary, () => true, true).prepare() })
  expect(omitted).toEqual({ canvas_id: canvasId, version, read_only: true, selection: [] })
  expect(frame()).toBe(ordinary); expect(ordinary.contentDocument!.querySelector('textarea')).toBe(draft)
  expect(draft).toHaveValue('Ask about this composition'); expect(ordinary).toBeVisible()
  expect(screen.queryByRole('log', { name: 'Private Robots conversation' })).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

test('an editable workspace clip offers captions without background media and honors Assets restrictions',async()=>{
  const scope=(blocked_screens:string[])=>parseWorkspaceScreenScope({actor_id:actor,site_id:site,role:'marketing',
    blocked_screens,location_restricted:false,canvas_features:{editor:true,assistant:true,media:false,transcription:true}},actor,site)
  mockScope.read=scope([])
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  const video=`<main class="cv-stage" data-cv-runtime="1" data-duration-ms="5000" data-width="1920" data-height="1080"><div class="cv-layer cv-video" data-layer-id="take" data-name="Take" data-workspace-video="${randomUUID()}:${'a'.repeat(64)}"></div></main>`
  mockTransport.getCanvas.mockResolvedValue({...snapshot,html:video,bytes:video.length,head_version:version,permissions:{...snapshot.permissions,edit:true}})
  const page=<ScreenAccessProvider><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>
    <CanvasEditorScreen canvasId={canvasId}/>
  </WorkspaceWithAssistant></ScreenAccessProvider>
  const view=render(page)
  fireEvent.click(button('Help'))
  fireEvent.click(await screen.findByRole('button',{name:'Clip: Take'}))
  const prepare=()=>bindCanvasChat(frame(),()=>true,true).prepare('Agrega captions a mi video, y pequeñas animaciones explicativas encima de la cabeza')
  let pending!:Promise<CanvasHint|undefined>
  await act(async()=>{pending=prepare()})
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('Transcribe this clip?')
  await act(async()=>{fireEvent.click(button('Classic captions'))})
  expect(await pending).toMatchObject({speech:{layer:'take',mode:'classic'}})
  mockScope.read=scope(['assets'])
  view.rerender(<ScreenAccessProvider><WorkspaceWithAssistant sidebarWidth={0} topbar={<HelpButton />}>
    <CanvasEditorScreen canvasId={canvasId}/>
  </WorkspaceWithAssistant></ScreenAccessProvider>)
  await act(async()=>{pending=prepare()})
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('No audio will be sent')
  await act(async()=>{fireEvent.click(button('Ask only'))})
  expect(await pending).not.toHaveProperty('speech')
})

test('revoking the Canvas feature during save retires the hint even if access returns; the Robots frame stays mounted', async () => {
  const verify = Promise.withResolvers<CanvasSnapshot>()
  mockTransport.getCanvas.mockResolvedValueOnce(snapshot).mockReturnValueOnce(verify.promise)
  const view = render(<EditorPage />), ordinary = frame()
  fireEvent.click(await screen.findByRole('button', { name: 'Clip: Headline' }))
  const turn = bindCanvasChat(ordinary, () => true, true)
  let pending!: Promise<CanvasHint | undefined>
  await act(async () => { pending = turn.prepare() })
  const rejected = expect(pending).rejects.toThrow(/changed/)
  await waitFor(() => expect(mockTransport.getCanvas).toHaveBeenCalledTimes(2))
  mockScope.read = readScope(false); view.rerender(<EditorPage />)
  expect(await ordinary.canvasChatHost!.prepare()).toBeUndefined()
  mockScope.read = readScope(true); view.rerender(<EditorPage />)
  await act(async () => { verify.resolve(snapshot) }); await rejected
  expect(frame()).toBe(ordinary); expect(ordinary).toBeVisible(); expect(fetch).not.toHaveBeenCalled()
})
