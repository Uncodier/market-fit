import { useSyncExternalStore } from 'react'
import '@testing-library/jest-dom'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TextEncoder } from 'node:util'
import { SourcePanel } from '@/app/components/canvas/editor/SourcePanel'
import { CanvasDraftSession } from '@/app/components/canvas/editor/draft-session'
import { parseCanvasDocument } from '@/lib/canvas/document'
import type { CanvasSnapshot, CanvasTransport } from '@/lib/canvas/transport'

beforeAll(() => {
  Object.assign(globalThis, { TextEncoder })
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: () => 'synthetic-layer' })
})
const element = '<p>one\r\ntwo</p>'
const html = '<body><!--😀-->\r\n\n' + element + '\r' + element + '\n</body>'
function panel(initial = html) {
  const session = new CanvasDraftSession({} as CanvasTransport,
    { html: initial, permissions: { edit: true } } as CanvasSnapshot, false, jest.fn())
  const proposed = jest.fn(), report = jest.fn()
  function Host() {
    const { source } = useSyncExternalStore(session.subscribe, session.getState)
    return <SourcePanel session={session} doc={parseCanvasDocument(source)} report={report}
      propose={(to, id) => proposed({ from: source, to, id })} />
  }
  render(<Host />)
  const area = screen.getByRole('textbox', { name: 'HTML source' }) as HTMLTextAreaElement
  const select = (start: number, end = start) => {
    act(() => area.setSelectionRange(start, end)) // native select; no synthetic keyUp
  }
  // Exercise the actual beforeinput listener and React's controlled input, with
  // the pre-mutation range and the post-mutation caret a browser would supply.
  const edit = (start: number, end: number, text: string, type = 'insertText', backspace = false) => {
    select(backspace ? end : start, end)
    fireEvent(area, new InputEvent('beforeinput', { bubbles: true, inputType: type }))
    const value = area.value.slice(0, start) + text + area.value.slice(end)
    const caret = start + text.length
    act(() => { fireEvent.input(area, { target: { value, selectionStart: caret, selectionEnd: caret }, inputType: type }) })
  }
  return { area, edit, select, session, proposed, report, wrap: screen.getByRole('button', { name: /Wrap selected/ }) }
}

test('edits the selected newline of an equal run, not its neighbor, then commits one undo step', () => {
  const { area, edit, session } = panel()
  const lf = area.value.indexOf('\n')
  edit(lf, lf + 1, '', 'deleteContentBackward', true) // remove the CRLF, keep the bare LF
  edit(area.value.lastIndexOf('two'), area.value.lastIndexOf('two') + 3, 'changed 😀')
  expect(session.getState().source).toBe(html) // still a field buffer
  fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true })
  expect(session.getState().source).toBe(html.replace('\r\n\n', '\n').replace('two</p>\n', 'changed 😀</p>\n'))
  act(() => session.undo())
  expect(session.getState().source).toBe(html)
  expect(session.canUndo).toBe(false)
  session.dispose()
})

test('deleting between a lone CR and LF does not swallow a visible line or move the caret', () => {
  const { area, edit, session } = panel('😀\rX\nend\r\n')
  const at = area.value.indexOf('X')
  edit(at, at + 1, '', 'deleteContentBackward', true)
  expect(area.value).toBe('😀\n\nend\n')
  expect(area.selectionStart).toBe(at)
  fireEvent.blur(area)
  expect(session.getState().source).toBe('😀\r\n\nend\r\n')
  session.dispose()
})

test('input without beforeinput preserves the unchanged suffix, including its raw line endings', () => {
  const { area, session } = panel()
  fireEvent.change(area, { target: { value: area.value.replace('😀', '☀') } })
  fireEvent.blur(area)
  expect(session.getState().source).toBe(html.replace('😀', '☀'))
  session.dispose()
})

test('a stale buffered selection cannot wrap or overwrite a newer document; Escape drops only the buffer', () => {
  const { area, edit, select, proposed, report, session, wrap } = panel()
  edit(0, 0, '<!--draft-->')
  select(area.value.lastIndexOf('<p>'), area.value.lastIndexOf('</p>') + 4)
  const newer = '<!--newer-->' + html
  act(() => session.edit(newer, html))
  fireEvent.click(wrap)
  expect(proposed).not.toHaveBeenCalled(); expect(report).toHaveBeenCalledWith(expect.stringContaining('Source changed'))
  expect(area.value).toMatch(/^<!--draft-->/)
  fireEvent.keyDown(area, { key: 'Escape' })
  expect(session.getState().source).toBe(newer); expect(session.getState().buffered).toBe(false)
  expect(wrap).toBeDisabled()
  session.dispose()
})

test('composition cannot flush unfinished text; a deferred blur commits the final value just once', () => {
  const { area, edit, session } = panel()
  const start = area.value.lastIndexOf('one')
  fireEvent.compositionStart(area)
  edit(start, start + 3, '語', 'insertCompositionText')
  fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true, isComposing: true })
  fireEvent.blur(area)
  expect(() => session.commitBuffer()).toThrow('Finish composing')
  expect(session.getState().source).toBe(html)
  fireEvent.compositionEnd(area, { data: '語' })
  expect(session.getState().source).toBe(html.replace('\r<p>one', '\r<p>語'))
  expect(session.getState().buffered).toBe(false)
  act(() => session.undo()); expect(session.getState().source).toBe(html)
  expect(session.canUndo).toBe(false)
  session.dispose()
})

test('wrap uses the edited base and the selected second element, preserving surrounding raw bytes', () => {
  const { area, edit, select, proposed, report, session, wrap } = panel()
  const at = area.value.indexOf('😀')
  edit(at, at + 2, '😄!')
  const start = area.value.lastIndexOf('<p>'), end = area.value.lastIndexOf('</p>') + 4
  select(start, end - 1)
  fireEvent.click(wrap) // no blur: the button must commit the field before proposing
  expect(proposed).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith(expect.stringContaining('complete'))
  edit(at, at + 3, '🚀!!')
  select(area.value.lastIndexOf('<p>'), area.value.lastIndexOf('</p>') + 4)
  fireEvent.click(wrap)
  expect(proposed).toHaveBeenCalledTimes(1)
  const { from, to, id } = proposed.mock.calls[0][0]
  const updated = html.replace('😀', '🚀!!')
  expect(from).toBe(updated)
  const layer = parseCanvasDocument(to).layers.find(l => l.id === id)!
  const inserted = to.slice(layer.range.start, layer.range.end)
  expect(inserted).toContain(`>${element}</div>`)
  expect(to.slice(0, to.lastIndexOf('<main'))).toBe(updated.slice(0, updated.lastIndexOf(element)))
  expect(to.slice(to.lastIndexOf('</main>') + 7)).toBe('\n</body>')
  expect(session.getState().source).toBe(updated) // review only
  session.dispose()
})
