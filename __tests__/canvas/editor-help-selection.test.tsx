import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { usePathname, useSearchParams } from 'next/navigation'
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
const frame = () => screen.getByTitle<HTMLIFrameElement>('Robots conversation')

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

test('opening ordinary Help before a pinned revision loads keeps both drafts; only an explicit private send uses its verified selection', async () => {
  const load = Promise.withResolvers<CanvasSnapshot>(), verify = Promise.withResolvers<CanvasSnapshot>()
  mockTransport.getCanvas.mockReturnValueOnce(load.promise).mockReturnValueOnce(verify.promise)
  // Stop at the outgoing HTTP boundary; never execute an assistant turn.
  jest.mocked(fetch).mockRejectedValueOnce(new Error('Offline fixture'))
  render(<EditorPage />)
  fireEvent.click(button('Help'))
  const ordinary = frame()
  expect(ordinary).toHaveAttribute('src', editorSrc)
  expect(ordinary).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Canvas selection' })).toBeNull()
  // jsdom doesn't boot /robots. Keep a draft in its browsing document to detect reloads, not just a stable src.
  const browsingDocument = ordinary.contentDocument
  expect(browsingDocument).not.toBeNull()
  browsingDocument!.write('<!doctype html><textarea aria-label="Ordinary draft"></textarea>')
  const ordinaryDraft = browsingDocument!.querySelector('textarea')!
  fireEvent.change(ordinaryDraft, { target: { value: 'Unsent workspace question' } })
  await act(async () => { load.resolve(snapshot) })
  fireEvent.click(await screen.findByRole('button', { name: 'Clip: Headline' }))
  fireEvent.change(screen.getByLabelText('Playhead (ms)'), { target: { value: '1250' } })
  expect(frame()).toBe(ordinary)
  expect(frame().contentDocument).toBe(browsingDocument)
  expect(frame().contentDocument?.querySelector('textarea')).toHaveValue('Unsent workspace question')
  expect(ordinary).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message to Robots' })).toBeNull()
  fireEvent.click(button('Canvas selection'))
  expect(await screen.findByRole('button', { name: 'Using selection: Headline · 00:01.250' })).toBeVisible()
  expect(ordinary).not.toBeVisible()
  const message = 'Describe this layer'
  const composer = screen.getByRole('textbox', { name: 'Message to Robots' })
  fireEvent.change(composer, { target: { value: message } })
  const mode = button('Canvas selection')
  expect(mode).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(mode)
  expect(mode).toHaveAttribute('aria-pressed', 'false')
  expect(frame()).toBe(ordinary)
  expect(frame().contentDocument).toBe(browsingDocument)
  expect(frame().contentDocument?.querySelector('textarea')).toBe(ordinaryDraft)
  expect(ordinaryDraft).toHaveValue('Unsent workspace question')
  expect(ordinary).toBeVisible()
  expect(composer).toBeInTheDocument()
  expect(composer).not.toBeVisible()
  fireEvent.click(button('Canvas selection'))
  expect(screen.getByRole('textbox', { name: 'Message to Robots' })).toBe(composer)
  expect(composer).toHaveValue(message)
  expect(mockTransport.getCanvas).toHaveBeenCalledTimes(1)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(button('Send'))
  await waitFor(() => expect(mockTransport.getCanvas).toHaveBeenCalledTimes(2))
  expect(mockTransport.getCanvas).toHaveBeenLastCalledWith(canvasId, version)
  expect(fetch).not.toHaveBeenCalled()

  await act(async () => { verify.resolve(snapshot) })
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const [[url, init]] = jest.mocked(fetch).mock.calls
  expect(url).toBe('/api/robots/instance/assistant')
  expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: {
    'x-canvas-expected-actor': actor, 'x-canvas-expected-site': site,
  } })
  expect(JSON.parse(String(init?.body))).toEqual({ site_id: site, request_id: expect.any(String), message, screen_read_only: true,
    screen_context: { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id: canvasId, version },
      selection: [{ kind: 'layer', id: 'headline' }], view: { mode: 'design', playhead_ms: 1250 } },
  })
  expect(frame()).toBe(ordinary)
  expect(ordinary).toHaveAttribute('src', editorSrc)
  expect(ordinary).not.toBeVisible()
}, 15_000)

test('revoking Canvas selection during revision verification retires the private draft and never dispatches or replays it', async () => {
  const verify = Promise.withResolvers<CanvasSnapshot>()
  mockTransport.getCanvas.mockResolvedValueOnce(snapshot).mockReturnValueOnce(verify.promise)
  const view = render(<EditorPage />)
  const ordinary = frame()
  fireEvent.click(await screen.findByRole('button', { name: 'Clip: Headline' }))
  fireEvent.click(button('Canvas selection'))
  const privateDraft = await screen.findByRole('textbox', { name: 'Message to Robots' })
  fireEvent.change(privateDraft, { target: { value: 'Private question still being verified' } })
  fireEvent.click(button('Send'))
  await waitFor(() => expect(mockTransport.getCanvas).toHaveBeenCalledTimes(2))

  mockScope.read = readScope(false)
  view.rerender(<EditorPage />)
  expect(privateDraft).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Canvas selection' })).toBeNull()
  expect(frame()).toBe(ordinary)
  expect(ordinary).toBeVisible()
  mockScope.read = readScope(true)
  view.rerender(<EditorPage />)
  await act(async () => { verify.resolve(snapshot) })
  expect(frame()).toBe(ordinary)
  expect(ordinary).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message to Robots' })).toBeNull()
  fireEvent.click(button('Canvas selection'))
  expect(await screen.findByRole('textbox', { name: 'Message to Robots' })).toHaveValue('')
  expect(fetch).not.toHaveBeenCalled()
  expect(sessionStorage.length).toBe(0)
}, 15_000)