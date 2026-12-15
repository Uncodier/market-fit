import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { randomUUID } from 'node:crypto'
import { StrictMode } from 'react'
import { TextDecoder, TextEncoder } from 'node:util'
import { ReadableStream } from 'node:stream/web'
import { ScreenWithAssistant } from '@/app/components/screen-assistant/ScreenWithAssistant'
import { AssistantLayout } from '@/app/components/screen-assistant/AssistantLayout'
import { CanvasScreenWithAssistant, CanvasCollectionWithAssistant } from '@/app/components/screen-assistant/CanvasScreenWithAssistant'
import { type ScreenAssistantAdapter, type ScreenEnvelope, type ScreenSelection } from '@/app/components/screen-assistant/contract'
import { useAssetAssistant } from '@/app/assets/components/asset-assistant'
import type { CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { readPrivateTurn } from '@/app/components/screen-assistant/private-turn'
import { expectedProof } from '@/lib/canvas/screen-outcome'
import { openScreenAssistant } from '@/app/components/screen-assistant/help-event'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { createPendingInstance } from '@/lib/robots/create-pending-instance'

jest.mock('@/lib/robots/create-pending-instance', () => ({ createPendingInstance: jest.fn() }))
import { useSearchParams } from 'next/navigation'
import { CardWithAssistant } from '@/app/components/screen-assistant/CardWithAssistant'

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
let mockActor = id(1), mockSite = id(2), mockAllowed = true, width = 1200
let mockCanvasEnabled = true, mockAssetsEnabled = true
const refId = id(3), instance = id(4)
const mockPush = jest.fn(), http = jest.fn()
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({ isReady: true,
  verifiedWorkspaceLists: { actorId: mockActor, siteId: mockSite }, canAccessNavKey: () => mockAllowed }) }))
jest.mock('@/app/canvas/use-canvas-features', () => ({ useCanvasFeatures: () => ({ editor: mockCanvasEnabled, assistant: mockCanvasEnabled, screen_assistant: mockAssetsEnabled, loading: false, unavailable: false }) }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: mockSite } }) }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('next/navigation', () => ({ usePathname: () => '/assets', useSearchParams: jest.fn(),
  useRouter: () => ({ push: mockPush, replace: mockPush }) }))

function selection(layer = 'Headline', revision = 4, resource = refId): ScreenSelection {
  return { label: layer, hint: { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id: resource, version: revision },
    selection: [{ kind: 'layer', id: layer.toLowerCase() }], view: { mode: 'design', playhead_ms: 1250 } } }
}
function adapter(resource = randomUUID()): ScreenAssistantAdapter {
  const s = selection('Title', 2, resource)
  return { binding: { actorId: mockActor, siteId: mockSite, screen: 'canvases', resourceId: resource }, selection: s,
    freezeBeforeSend: async () => s, onReceipt: jest.fn() }
}
function receipt(resource: string, version: number) {
  return { saved: true, changed: true, canvas_id: resource, version, editor_path: `/canvas/${resource}?version=${version}` }
}
function json(data: unknown, status = 200) {
  return { status, ok: status >= 200 && status < 300, headers: new Headers({ 'content-type': 'application/json' }),
    body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify(data))); c.close() } }) }
}
function sent(i = 0): ScreenEnvelope { return JSON.parse(http.mock.calls[i][1].body) }
function ack(data: ScreenEnvelope, extra: object = {}) {
  return { success: true, status: 'completed', request_id: data.request_id, instance_id: data.instance_id ?? instance,
    instance_node_id: data.instance_node_id, ...expectedProof(data.site_id, data.screen_context), text: 'Private answer', ...extra }
}
function button(name: string) { return screen.getByRole('button', { name }) }
function message() { return screen.getByRole('textbox', { name: 'Message to Robots' }) }
function enter(text: string) { fireEvent.change(message(), { target: { value: text } }); fireEvent.click(button('Send')) }
async function open() { fireEvent.click(screen.queryByRole('button', { name: 'Assistant' }) ?? button('Help')); await screen.findByRole('textbox', { name: 'Message to Robots' }) }
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
function Host() { return <><StickyHeader>Host filters</StickyHeader><input aria-label="Host draft" /></> }

beforeAll(() => {
  Object.assign(globalThis, { TextEncoder, TextDecoder })
  Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: randomUUID })
})
beforeEach(() => {
  mockActor = randomUUID(); mockSite = id(2); mockAllowed = true; mockCanvasEnabled = true; mockAssetsEnabled = true; width = 1200
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 800, top: 135 }) as DOMRect)
  http.mockReset(); global.fetch = http; mockPush.mockClear(); sessionStorage.clear(); localStorage.clear()
})
afterEach(() => jest.restoreAllMocks())

test('native paired/overlay layouts retain host and draft, retain host chrome, ignore Robots navigation and restore focus', async () => {
  width = 390
  const a = adapter()
  render(<><StickyHeader>Host filters</StickyHeader><ScreenWithAssistant adapter={a}><input aria-label="Host draft" /></ScreenWithAssistant></>)
  const host = screen.getByLabelText('Host draft'); fireEvent.change(host, { target: { value: 'unsaved edit' } })
  await open(); const overlay = screen.getByRole('dialog', { name: 'Robots assistant' })
  expect(overlay).not.toHaveAttribute('aria-modal'); expect(host).toBe(screen.getByLabelText('Host draft'))
  const filters = screen.getByText('Host filters')
  expect(filters).toBeVisible(); expect(filters.closest('[data-assistant-layout], [inert]')).toBeNull()
  expect(overlay.parentElement).toHaveStyle({ height: `${window.innerHeight - 135}px` })
  expect(within(overlay).getByRole('log', { name: 'Private Robots conversation' })).not.toHaveClass('pt-12')
  expect(overlay.querySelector('header,[data-topbar],[class~="h-[calc(var(--topbar-height)+var(--workspace-header-height))]"]')).toBeNull()
  fireEvent.change(message(), { target: { value: 'draft ask' } })
  window.dispatchEvent(new CustomEvent('robot:send-message', { detail: { text: 'not mine' } }))
  fireEvent.keyDown(message(), { key: 'Escape' }); expect(screen.getByText('Host filters')).toBeVisible()
  await waitFor(() => expect(button('Assistant')).toHaveFocus()); expect(host).toHaveValue('unsaved edit')
  width = 1200; await open(); expect(screen.getByRole('complementary')).toBeVisible(); expect(message()).toHaveValue('draft ask')
  expect(screen.getByText('Host filters')).toBe(filters)
  expect(screen.getByRole('complementary').parentElement).toHaveStyle({ height: `${window.innerHeight - 135}px` })
  const separator = screen.getByRole('separator'); fireEvent.keyDown(separator, { key: 'Home' }); expect(separator).toHaveAttribute('aria-valuenow', '320')
  expect(http).not.toHaveBeenCalled(); expect(mockPush).not.toHaveBeenCalled()
})

test('a new private instance leaves prior work untouched and is used by the next explicit send', async () => {
  const newId = randomUUID()
  jest.mocked(createPendingInstance).mockResolvedValueOnce({ id: newId } as Awaited<ReturnType<typeof createPendingInstance>>)
  const a = adapter()
  render(<ScreenWithAssistant adapter={a}><input aria-label="Host draft" /></ScreenWithAssistant>)
  await open()
  expect(button('Close assistant')).toHaveClass('left-1')
  fireEvent.click(button('New instance'))
  await waitFor(() => expect(message()).toBeEnabled())
  expect(createPendingInstance).toHaveBeenCalledWith(mockSite, expect.any(Function), mockActor)
  expect(http).not.toHaveBeenCalled()
  http.mockImplementationOnce(async () => json(ack(sent())))
  enter('Review this layer')
  await waitFor(() => expect(sent().instance_id).toBe(newId))
  expect(sent().screen_context?.resource.id).toBe(a.binding.resourceId)
  expect(mockPush).not.toHaveBeenCalled()
})

test('page pane fits between a wrapped toolbar and the visible dock or keyboard, whichever starts first', () => {
  const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 })
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: 390, top: this.hasAttribute('data-mobile-workspace-navigation') ? 713 : 157, height: 60 } as DOMRect
  })
  const previous = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport })
  try {
    render(<><AssistantLayout paneKey="test" body="Conversation" open>Editor</AssistantLayout><nav data-mobile-workspace-navigation /></>)
    const layout = screen.getByRole('dialog').parentElement
    expect(layout).toHaveStyle({ height: '556px' })
    viewport.height = 420; act(() => { viewport.dispatchEvent(new Event('resize')) })
    expect(layout).toHaveStyle({ height: '263px' })
  } finally {
    if (previous) Object.defineProperty(window, 'visualViewport', previous)
    else Reflect.deleteProperty(window, 'visualViewport')
  }
})

test('samples the editor once before flush; a later click only changes the next message; collapse never aborts or duplicates', async () => {
  const gate = deferred<void>(), network = deferred<ReturnType<typeof json>>()
  let live = selection('Headline')
  const editorRef = { current: { getSelection: jest.fn(() => live), flushSelection: jest.fn(async (s: ScreenSelection) => {
    await gate.promise; return { ...s, hint: { ...s.hint, resource: { kind: 'canvas', id: refId, version: 5 } } }
  }), receiveReceipt: jest.fn() } as unknown as CanvasEditorHandle }
  const host = () => <><button onClick={e => openScreenAssistant(e.currentTarget)}>Help</button><CanvasScreenWithAssistant canvasId={refId} selection={live} editorRef={editorRef}><Host /></CanvasScreenWithAssistant></>
  const view = render(host()); await screen.findByRole('textbox', { name: 'Message to Robots' })
  expect(button('Canvas selection')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('complementary', { name: 'Robots assistant' })).toBeVisible()
  expect(button('Close assistant')).not.toHaveTextContent(/./)
  expect(http).not.toHaveBeenCalled()
  http.mockReturnValueOnce(network.promise); enter('Make this larger'); expect(editorRef.current.getSelection).toHaveBeenCalledTimes(1)
  expect(http).not.toHaveBeenCalled(); live = selection('Photo'); view.rerender(host()); expect(screen.getByText(/Using selection: Photo/)).toBeVisible()
  await act(async () => { gate.resolve() }); expect(http).toHaveBeenCalledTimes(1)
  expect(sent().screen_context).toMatchObject({ resource: { version: 5 }, selection: [{ id: 'headline' }], view: { playhead_ms: 1250 } })
  expect(sent()).not.toHaveProperty('instance_id'); expect(http.mock.calls[0][1].headers['x-canvas-expected-actor']).toBe(mockActor)
  fireEvent.click(button('Close assistant')); expect(http.mock.calls[0][1].signal.aborted).toBe(false)
  live = selection('Photo', 5); view.rerender(host())
  const r = receipt(refId, 6); await act(async () => { network.resolve(json(ack(sent(), { receipt: r }))) })
  expect(editorRef.current.receiveReceipt).toHaveBeenCalledWith(r); await open(); expect(screen.getByText('Private answer')).toBeVisible()
  const selectionBar = () => screen.getByRole('button', { name: /^Using selection: Photo/ })
  const details = screen.getByText('layer: photo')
  expect(selectionBar()).toHaveAttribute('aria-expanded', 'false')
  expect(details).not.toBeVisible()
  fireEvent.click(selectionBar())
  expect(selectionBar()).toHaveAttribute('aria-expanded', 'true')
  expect(details).toBeVisible()
  fireEvent.click(button('Dismiss'))
  expect(screen.queryByRole('button', { name: /^Using selection:/ })).not.toBeInTheDocument()
  fireEvent.click(button('Include'))
  expect(selectionBar()).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button('Dismiss')); http.mockImplementationOnce(async () => json(ack(sent(1))))
  enter('Now describe the whole document'); await waitFor(() => expect(message()).toBeEnabled())
  expect(sent(1)).toMatchObject({ instance_id: instance, screen_context: { selection: [], view: { mode: 'design' } } }); expect(sent(1).screen_context?.view).not.toHaveProperty('playhead_ms')
  expect(http).toHaveBeenCalledTimes(2); expect(mockPush).not.toHaveBeenCalled(); expect(localStorage.length + sessionStorage.length).toBe(0)
})

test('failed save and a retired pre-send barrier never dispatch; retired reply never reaches new host', async () => {
  const a = adapter(), b = adapter(), first = deferred<ScreenSelection | null>(), network = deferred<ReturnType<typeof json>>()
  a.freezeBeforeSend = jest.fn().mockRejectedValueOnce(Error('Save conflict')).mockReturnValueOnce(first.promise)
  const host = (x: ScreenAssistantAdapter) => <ScreenWithAssistant adapter={x}><Host /></ScreenWithAssistant>
  const view = render(host(a)); await open(); enter('pending'); expect(await screen.findByText('Save conflict')).toBeVisible(); expect(message()).toHaveValue('pending')
  fireEvent.click(button('Send')); view.rerender(host(b)); await act(async () => { first.resolve(a.selection) }); expect(http).not.toHaveBeenCalled()
  await open(); expect(message()).toHaveValue(''); http.mockReturnValueOnce(network.promise); enter('private request'); await waitFor(() => expect(http).toHaveBeenCalledTimes(1))
  view.rerender(host(a)); await open(); await act(async () => { network.resolve(json(ack(sent(), { receipt: receipt(b.binding.resourceId!, 3) }))) })
  expect(b.onReceipt).not.toHaveBeenCalled(); expect(a.onReceipt).not.toHaveBeenCalled(); expect(screen.queryByText('Private answer')).toBeNull(); expect(message()).toHaveValue('')
})

test('stopped turn survives remount using a tab locator; only confirmed completion unlocks the composer', async () => {
  const a = adapter(); const host = () => <StrictMode><ScreenWithAssistant adapter={a}><Host /></ScreenWithAssistant></StrictMode>
  const view = render(host()); await open(); http.mockImplementationOnce((_url, init) => new Promise((_ok, fail) => init.signal.addEventListener('abort', () => fail(Error('aborted')))))
  enter('Fade it'); await screen.findByText('Thinking…'); fireEvent.click(button('Stop')); await screen.findByText('Check status')
  expect(button('Send')).toBeDisabled(); const original = sent(); view.unmount(); render(host()); await open()
  expect(http).toHaveBeenCalledTimes(1); expect(screen.queryByText('Fade it')).toBeNull()
  expect(sessionStorage.length).toBe(1); const stored = sessionStorage.getItem(sessionStorage.key(0)!)!
  expect(stored).toContain(original.request_id); expect(stored).not.toMatch(/Fade it|Title|title|message|text|playhead|selection|"source|token/)
  const replay = { ...ack(original), text: undefined, replayed: true, receipt: receipt(a.binding.resourceId!, 3) }
  const ref = { request_id: original.request_id, site_id: original.site_id, screen_status: true }
  for (const [code, data] of [[202, { ...replay, status: 'running', success: false }],
    [202, { ...replay, status: 'failed_after_write', success: false }], [202, { ...replay, terminal: true }],
    [404, { execution_started: false, success: false }], [403, { execution_started: false, success: false }],
    [200, { ...replay, resource: { ...original.screen_context!.resource, version: 3 } }],
    [200, { ...replay, text: 'Must never restore private replies' }]] as const) {
    http.mockResolvedValueOnce(json(data, code)); fireEvent.click(button('Check status')); await screen.findByText('Check status')
    expect(sent(http.mock.calls.length - 1)).toEqual(ref); expect(button('Send')).toBeDisabled(); expect(a.onReceipt).not.toHaveBeenCalled()
    expect(sessionStorage.length).toBe(1); expect(screen.queryByRole('link')).toBeNull()
  }
  http.mockResolvedValueOnce(json(replay)); fireEvent.click(button('Check status'))
  expect(await screen.findByRole('link', { name: 'View saved version 3' })).toBeVisible(); expect(a.onReceipt).toHaveBeenCalledTimes(1)
  expect(message()).toBeEnabled(); expect(screen.queryByText('Fade it')).toBeNull(); expect(sessionStorage.length).toBe(0)
})

test('Assets binds only a selected id, never paths or Canvas tools; blocked or artifact host retires protected controls', async () => {
  function Assets() {
    const a = useAssetAssistant([{ site_id: mockSite, id: refId, name: 'Interview', file_path: '/secret' } as { site_id: string; id: string; name: string }], true)
    return <ScreenWithAssistant adapter={a.adapter} open={a.open} onOpenChange={a.setOpen} hideToggle>{a.ask && <button onClick={() => a.ask!(refId)}>Ask asset</button>}<Host /></ScreenWithAssistant>
  }
  mockAssetsEnabled = false; const view = render(<Assets />); expect(screen.queryByRole('button', { name: 'Ask asset' })).toBeNull()
  mockCanvasEnabled = false; mockAssetsEnabled = true; view.rerender(<Assets />); fireEvent.click(button('Ask asset')); await screen.findByText('Using selection: Interview')
  http.mockImplementationOnce(async () => json(ack(sent()))); enter('What type is it?'); await screen.findByText('Private answer')
  expect(sent().screen_context).toEqual({ schema_version: 1, screen_key: 'assets', resource: { kind: 'asset', id: refId }, selection: [{ kind: 'asset', id: refId }], view: { mode: 'library' } })
  expect(JSON.stringify(sent())).not.toMatch(/Interview|secret|tools|instance_id/); expect(sent().screen_read_only).toBe(true)
  mockAllowed = false; view.rerender(<Assets />); expect(screen.queryByText('Private answer')).toBeNull(); expect(screen.queryByRole('button', { name: 'Ask asset' })).toBeNull()
  mockAllowed = true; jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams('artifact=true') as ReturnType<typeof useSearchParams>); view.rerender(<Assets />)
  expect(screen.queryByRole('button', { name: 'Ask asset' })).toBeNull(); expect(screen.queryByText('Host filters')).toBeNull()
})

test('collection send never chooses a document; a receipt is an explicit version link, not an implicit route change', async () => {
  const callback = jest.fn(); render(<><button onClick={e => openScreenAssistant(e.currentTarget)}>Help</button><CanvasCollectionWithAssistant onReceipt={callback}>Library</CanvasCollectionWithAssistant></>); await open()
  http.mockImplementationOnce(async () => json(ack(sent(), { receipt: receipt(refId, 1) }))); enter('Create a new title card')
  const link = await screen.findByRole('link', { name: 'View saved version 1' }); expect(link).toHaveAttribute('href', `/canvas/${refId}?version=1`)
  expect(sent().collection_context).toEqual({ schema_version: 1, screen_key: 'canvases' }); expect(sent().screen_context).toBeUndefined(); expect(mockPush).not.toHaveBeenCalled(); expect(callback).toHaveBeenCalledTimes(1)
})

test('full card shares the editor tree, binds instance and node without publishing answer or updating result', async () => {
  const s = selection('Headline'); s.hint.screen_key = 'contentCreator'
  const callback = jest.fn(), barrier = jest.fn(async () => s)
  const row = { actorId: mockActor, siteId: mockSite, instanceId: instance, instanceNodeId: id(10), canvasId: refId,
    readOnly: true, selection: s, freezeBeforeSend: barrier, onReceipt: callback }
  const host = (enabled: boolean) => <CardWithAssistant {...row} detail={enabled ? 'full' : 'compact'} enabled={enabled}><Host /></CardWithAssistant>
  const view = render(host(false)), original = screen.getByLabelText('Host draft'); expect(screen.queryByRole('button', { name: 'Assistant' })).toBeNull()
  view.rerender(host(true)); await open(); expect(screen.getByLabelText('Host draft')).toBe(original); expect(http).not.toHaveBeenCalled()
  http.mockImplementationOnce(async () => json(ack(sent(), { instance_node_id: row.instanceNodeId }))); enter('Explain this layer')
  await screen.findByText('Private answer'); expect(sent()).toMatchObject({ instance_id: instance, instance_node_id: row.instanceNodeId, screen_context: s.hint, screen_read_only: true })
  expect(sent()).not.toHaveProperty('screen_intent'); expect(callback).not.toHaveBeenCalled(); expect(barrier).toHaveBeenCalledTimes(1)
  view.rerender(host(false)); expect(screen.queryByText('Private answer')).toBeNull(); expect(screen.getByLabelText('Host draft')).toBe(original)
})

test('auth change retires the same resource immediately; only the original actor can reuse its instance hint', async () => {
  const a = adapter(), actor = a.binding.actorId
  const host = (actorId: string) => <ScreenWithAssistant adapter={{ ...a, binding: { ...a.binding, actorId } }}><Host /></ScreenWithAssistant>
  const view = render(host(actor)); await open(); http.mockImplementationOnce(async () => json(ack(sent()))); enter('Summarize'); await screen.findByText('Private answer')
  view.rerender(host(randomUUID())); await open(); expect(screen.queryByText('Private answer')).toBeNull()
  http.mockResolvedValueOnce(json({ success: false, execution_started: false, error: { message: 'Denied' } }, 403)); enter('New actor'); await screen.findByText('The screen request was not started.')
  expect(sent(1).instance_id).toBeUndefined(); view.rerender(host(actor)); await open(); expect(screen.queryByText('Private answer')).toBeNull()
  http.mockImplementationOnce(async () => json(ack(sent(2)))); enter('Continue'); await screen.findByText('Private answer'); expect(sent(2).instance_id).toBe(instance)
})

test('restored Q&A needs no write receipt; node and instance are exact and recovery never updates a retargeted card', async () => {
  const a = adapter(); a.binding = { ...a.binding, screen: 'contentCreator', instanceId: instance, nodeId: id(11) }
  a.selection!.hint.screen_key = 'contentCreator'
  const host = (binding = a.binding) => <ScreenWithAssistant adapter={{ ...a, binding }}><Host /></ScreenWithAssistant>
  const view = render(host()); await open(); http.mockRejectedValueOnce(Error('Lost response')); enter('Describe this title'); await screen.findByText('Check status')
  const original = sent(), replay = { ...ack(original), replayed: true, text: undefined }
  for (const binding of [{ ...a.binding, actorId: id(90) }, { ...a.binding, siteId: id(91) }, { ...a.binding, nodeId: id(92) },
    { ...a.binding, instanceId: id(93) }, { ...a.binding, resourceId: id(94) }, { ...a.binding, pinnedVersion: 2 }]) {
    view.rerender(host(binding)); await open(); expect(message()).toBeEnabled(); expect(screen.queryByText('Check status')).toBeNull()
  }
  view.rerender(host()); await open(); expect(http).toHaveBeenCalledTimes(1)
  http.mockResolvedValueOnce(json({ ...replay, instance_node_id: id(98) })); fireEvent.click(button('Check status')); await screen.findByText('Check status')
  expect(sent(1)).toEqual({ site_id: mockSite, screen_status: true, request_id: original.request_id, instance_id: instance, instance_node_id: id(11) })
  http.mockResolvedValueOnce(json(replay)); fireEvent.click(button('Check status')); await screen.findByText(/private answer was not restored/)
  expect(message()).toBeEnabled(); expect(screen.queryByRole('link')).toBeNull(); expect(screen.queryByText('Describe this title')).toBeNull()
  expect(screen.queryByText('Private answer')).toBeNull(); expect(a.onReceipt).not.toHaveBeenCalled(); expect(sessionStorage.length).toBe(0)
  http.mockRejectedValueOnce(Error('Lost another response')); enter('Change the title'); await screen.findByText('Check status')
  // Same node, same Canvas but the mounted editor has since advanced its base.
  const second = sent(3); a.selection = selection('Different', 10, a.binding.resourceId!); a.selection.hint.screen_key = 'contentCreator'
  view.rerender(host()); http.mockResolvedValueOnce(json({ ...ack(second), replayed: true, text: undefined, receipt: receipt(a.binding.resourceId!, 3) }))
  fireEvent.click(button('Check status')); await screen.findByRole('link', { name: 'View saved version 3' }); expect(a.onReceipt).not.toHaveBeenCalled()
})

test('does not dispatch without a durable tab reference', async () => {
  const a = adapter(); render(<ScreenWithAssistant adapter={a}><Host /></ScreenWithAssistant>); await open()
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('storage unavailable') })
  enter('Private request'); await screen.findByText(/Private request references are unavailable/)
  expect(message()).toBeDisabled(); expect(http).not.toHaveBeenCalled()
})

test.each(['wrong instance','wrong request','wrong node','wrong target','unsafe path','read only','generic SSE','missing proof','wrong host','wrong resource','wrong version','not complete','card result'])('rejects private result that does not prove its binding: %s', async problem => {
  const input: ScreenEnvelope = { site_id: mockSite, instance_id: instance, request_id: randomUUID(), message: 'Ask', screen_context: selection().hint }
  const data = ack(input, { receipt: receipt(refId, 5) })
  if (problem === 'read only') input.screen_read_only = true
  if (problem === 'wrong instance') data.instance_id = id(99)
  if (problem === 'wrong request') data.request_id = id(99)
  if (problem === 'wrong node') data.instance_node_id = id(99)
  if (problem === 'not complete') data.status = 'running'
  if (problem === 'missing proof') Object.assign(data, { resource: undefined })
  if (problem === 'wrong host') Object.assign(data, { screen_key: 'contentCreator' })
  if (problem === 'wrong resource') Object.assign(data, { resource: { ...data.resource, id: id(8) } })
  if (problem === 'wrong version') Object.assign(data, { resource: { ...data.resource, version: 3 } })
  if (problem === 'card result') Object.assign(data, { card_result: 'recorded' })
  if (problem === 'wrong target') Object.assign(data, { receipt: receipt(id(99), 5) })
  if (problem === 'unsafe path') Object.assign(data, { receipt: { ...receipt(refId, 5), editor_path: '/robots' } })
  const res = json(data); if (problem === 'generic SSE') res.headers.set('content-type', 'text/event-stream'); http.mockResolvedValueOnce(res)
  await expect(readPrivateTurn(mockActor, input, new AbortController().signal)).rejects.toThrow(/unconfirmed/)
})

test('embedded loading state omits the header spacer at every breakpoint', () => {
  const rendered = render(<MessagesSkeleton presentation="embedded" showComposerSkeleton={false} />)
  expect(rendered.container.querySelector('[class~="h-[calc(var(--topbar-height)+var(--workspace-header-height))]"]')).toBeNull()
})