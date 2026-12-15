import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { TextEncoder } from 'node:util'
import { EditorWorkspace } from '@/app/components/canvas/editor/EditorWorkspace'
import { CanvasDraftSession } from '@/app/components/canvas/editor/draft-session'
import type { CanvasSnapshot, CanvasTransport } from '@/lib/canvas/transport'
import { EditorPageShell } from './editor-page-shell'

const mockPush = jest.fn(), router = { push: mockPush }
jest.mock('next/navigation', () => ({ useRouter: () => router }))
jest.mock('@/app/components/canvas/CanvasFrame', () => ({ CanvasFrame: () => null }))
const id = '363346ee-11fd-43ac-aec8-8bc0a348b4df'
const snap = { id, title: 'Test', html: '<body>original</body>', version: 1, permissions: { edit: true } } as CanvasSnapshot
const receipt = { canvas_id: id, saved: true, changed: true, version: 2, editor_path: `/canvas/${id}?version=2` }
const button = (name: string) => screen.getByRole('button', { name })
const breadcrumbStatus = () => within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('status')
let session: CanvasDraftSession
beforeAll(() => { Object.assign(globalThis, { TextEncoder }) })
afterEach(() => {
  cleanup(); session?.dispose(); jest.restoreAllMocks(); mockPush.mockReset()
  Reflect.deleteProperty(window, 'navigation')
})
function native() {
  const nav = Object.assign(new EventTarget(), {
    currentEntry: { key: 'editor' }, traverseTo: jest.fn((to: string) => {
      commit(to); return { finished: Promise.resolve() }
    }),
  })
  Object.defineProperty(window, 'navigation', { configurable: true, value: nav })
  function commit(to: string) {
    const from = { ...nav.currentEntry, sameDocument: true }
    nav.currentEntry = { key: to }
    nav.dispatchEvent(Object.assign(new Event('currententrychange'), { navigationType: 'traverse', from }))
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
  const back = (key = 'back') => {
    const calls = nav.traverseTo.mock.calls.length
    act(() => commit(key)); return nav.traverseTo.mock.calls.length !== calls
  }
  return { nav, back }
}
async function dirtyEditor() {
  const write = jest.fn(), api = { newCanvasOperationId: () => id, commandCanvas: write }
  session = new CanvasDraftSession(api as unknown as CanvasTransport, snap, false, jest.fn())
  const view = render(<EditorPageShell canvasId={id}><EditorWorkspace canvasId={id} surface="page" detail="full"
    session={session} media={false} reload={jest.fn()} /></EditorPageShell>)
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  const field = await screen.findByLabelText('HTML source')
  fireEvent.change(field, { target: { value: 'keep this buffered edit' } })
  expect(session.getState().buffered).toBe(true)
  return { field, write, view }
}
test('failed save stays put; discard resumes only the latest exact destination, once', async () => {
  const { nav, back } = native(), { write, field, view } = await dirtyEditor()
  expect(back()).toBe(true)
  write.mockRejectedValueOnce(new Error('Synthetic rejection'))
  fireEvent.click(button('Save and continue'))
  expect(await screen.findByText('Synthetic rejection')).toBeVisible()
  expect(breadcrumbStatus()).toHaveTextContent(/^Save failed.*v1$/)
  expect(field).toHaveValue('keep this buffered edit')
  expect(nav.traverseTo.mock.calls).toEqual([['editor']]) // restore only
  expect(back('forward')).toBe(true)
  fireEvent.click(button('Discard and continue'))
  expect(field).toHaveValue(snap.html)
  expect(write).toHaveBeenCalledTimes(1)
  expect(nav.traverseTo.mock.calls).toEqual([['editor'], ['editor'], ['forward']])
  expect(back()).toBe(false) // clean
  fireEvent.change(field, { target: { value: 'new draft' } })
  view.unmount(); expect(back()).toBe(false) // no lingering browser interception
})
test('Cancel during an in-flight save revokes navigation, not the write', async () => {
  const { nav, back } = native(), { write } = await dirtyEditor()
  let finish!: (value: typeof receipt) => void
  write.mockImplementation(() => new Promise(ok => { finish = ok }))
  back(); fireEvent.click(button('Save and continue')); fireEvent.click(button('Discard and continue'))
  expect(breadcrumbStatus()).toHaveTextContent(/^Saving.*v1$/)
  expect(screen.getByRole('alertdialog')).toBeVisible()
  fireEvent.click(button('Cancel'))
  await act(async () => finish(receipt))
  expect(breadcrumbStatus()).toHaveTextContent(/^Saved v2$/)
  expect(session.isDirty).toBe(false); expect(nav.traverseTo.mock.calls).toEqual([['editor']])
  expect(screen.queryByRole('alertdialog')).toBeNull()
})
test('without entry keys, links and beforeunload still guard; never fabricate state or suppress an unknown pop', async () => {
  const push = jest.spyOn(history, 'pushState'), replace = jest.spyOn(history, 'replaceState')
  const go = jest.spyOn(history, 'go'), { field, write } = await dirtyEditor()
  expect(screen.getByText(/Save before using browser Back or Forward/)).toBeVisible()
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  const observed = jest.fn(); window.addEventListener('popstate', observed, { once: true })
  window.dispatchEvent(new PopStateEvent('popstate', { state: { opaque: 'unknown' } }))
  expect(observed).toHaveBeenCalledTimes(1); expect(screen.queryByRole('alertdialog')).toBeNull()
  const link = screen.getByRole('link', { name: 'Canvas' })
  expect(link).toHaveAttribute('href', '/canvas')
  fireEvent.click(link); fireEvent.click(button('Cancel'))
  expect(field).toHaveValue('keep this buffered edit'); expect(write).not.toHaveBeenCalled(); expect(mockPush).not.toHaveBeenCalled()
  fireEvent.click(link); write.mockResolvedValue(receipt); fireEvent.click(button('Save and continue'))
  await waitFor(() => expect(mockPush.mock.calls).toEqual([['/canvas']]))
  expect(write.mock.calls[0][1]).toEqual({ action: 'replace', expected_version: 1, html: 'keep this buffered edit' })
  expect(screen.queryByText(/Save before using browser Back or Forward/)).toBeNull()
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
  expect(push).not.toHaveBeenCalled(); expect(replace).not.toHaveBeenCalled(); expect(go).not.toHaveBeenCalled()
})
