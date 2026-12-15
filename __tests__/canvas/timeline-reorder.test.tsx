import { act, fireEvent, render, screen } from '@testing-library/react'
import { CanvasTimeline } from '@/app/components/canvas/editor/CanvasTimeline'
import { shelfDragType } from '@/app/components/canvas/editor/shelf-drag'
import { CanvasClock } from '@/app/components/canvas/editor/clock'
import { createCanvasStarter, parseCanvasDocument } from '@/lib/canvas/document'

class TestPointer extends MouseEvent {
  pointerId: number
  pointerType: string
  constructor(name: string, options: PointerEventInit) {
    super(name, options); this.pointerId = options.pointerId ?? 1; this.pointerType = options.pointerType ?? 'mouse'
  }
}
const hit = jest.fn()
beforeAll(() => {
  Object.assign(window, { PointerEvent: TestPointer })
  Object.assign(document, { elementFromPoint: hit })
  Object.assign(HTMLElement.prototype, { setPointerCapture: jest.fn() })
})
function setup(editable = true, locked = false) {
  const doc = parseCanvasDocument(createCanvasStarter({ title: 'Test' }))
  const [back, front] = doc.layers
  doc.layers = [back, { ...back, id: 'middle', name: 'Middle', locked }, { ...front, inMs: 1000, outMs: 3000 }]
  const props = { doc, editable, clock: new CanvasClock(), ids: [], dragging:true, onShelfDrop: jest.fn(), select: jest.fn(),
    patch: jest.fn(), report: jest.fn(), onReorder: jest.fn(), actions: <button>Layer actions</button> }
  const { rerender } = render(<CanvasTimeline {...props} />)
  const button = (name: string) => screen.getByRole('button', { name })
  const handle = button('Reorder Headline'), row = button('Background').closest('[data-track-index]')!
  jest.spyOn(row, 'getBoundingClientRect').mockReturnValue({ top: 50, height: 20 } as DOMRect)
  hit.mockReturnValue(row)
  const list = screen.getByRole('region', { name: 'Track list' })
  return { ...props, handle, row, button, list, rerenderTimeline: (layers: typeof doc.layers) => rerender(<CanvasTimeline {...props} doc={{ ...doc, layers }} />) }
}

test.each([[51, 'before'], [66, 'after']] as const)('row midpoint maps y=%d to a display-order %s insertion', (y, side) => {
  const { handle, row, onReorder, patch } = setup()
  fireEvent.pointerDown(handle, { clientY: 8 })
  fireEvent.pointerMove(handle, { clientY: y })
  expect(row).toHaveAttribute('data-insert', side)
  expect(onReorder).not.toHaveBeenCalled()
  fireEvent.pointerUp(handle, { clientY: y })
  expect(onReorder.mock.calls).toEqual([['headline', 'backdrop', side]])
  expect(row).not.toHaveAttribute('data-insert'); expect(patch).not.toHaveBeenCalled()
})

test.each(['pointer cancel', 'lost capture', 'Escape', 'release outside'])('%s abandons the preview without committing', mode => {
  const { handle, row, onReorder } = setup()
  fireEvent.pointerDown(handle, { clientY: 8 })
  fireEvent.pointerMove(handle, { clientY: 66 })
  fireEvent.pointerUp(handle, { pointerId: 9, clientY: 66 })
  expect(row).toHaveAttribute('data-insert', 'after')
  if (mode === 'pointer cancel') fireEvent.pointerCancel(handle)
  if (mode === 'lost capture') fireEvent.lostPointerCapture(handle)
  if (mode === 'Escape') fireEvent.keyDown(handle, { key: 'Escape' })
  if (mode === 'release outside') hit.mockReturnValue(null)
  fireEvent.pointerUp(handle, { clientY: 66 })
  expect(row).not.toHaveAttribute('data-insert'); expect(onReorder).not.toHaveBeenCalled()
})

test('dragging the name reorders without converting the release click into selection', () => {
  const { button, select, onReorder } = setup(), name = button('Headline')
  fireEvent.pointerDown(name, { clientY: 8 }); fireEvent.pointerUp(name, { clientY: 66 }); fireEvent.click(name)
  expect(select).not.toHaveBeenCalled(); expect(onReorder.mock.calls).toEqual([['headline', 'backdrop', 'after']])
  fireEvent.pointerDown(name, { clientY: 8 }); fireEvent.pointerUp(name, { clientY: 8 }); fireEvent.click(name, { ctrlKey: true })
  expect(select.mock.calls).toEqual([['headline', true]])
})

test('keyboard moves one display row; names extend selection and collapsed actions remain reachable', () => {
  const { handle, button, select, onReorder } = setup()
  fireEvent.keyDown(handle, { key: 'ArrowUp' })
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  fireEvent.keyDown(button('Reorder Background'), { key: 'ArrowUp' })
  expect(onReorder.mock.calls).toEqual([['headline', 'middle', 'after'], ['backdrop', 'middle', 'before']])
  for (const modifier of ['shiftKey', 'metaKey', 'ctrlKey']) fireEvent.click(button('Headline'), { [modifier]: true })
  expect(select.mock.calls).toEqual(Array(3).fill(['headline', true]))
  fireEvent.click(button('Timeline · 3 tracks'))
  expect(handle).not.toBeInTheDocument(); expect(button('Layer actions')).toBeVisible()
})

test.each([[false, false], [true, true]])('readonly or intervening locked layers block reorder', (editable, locked) => {
  const { handle, row, button, onReorder } = setup(editable, locked)
  expect(button('Reorder Middle')).toBeDisabled()
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  fireEvent.pointerDown(handle, { clientY: 8 }); fireEvent.pointerMove(handle, { clientY: 66 })
  expect(row).not.toHaveAttribute('data-insert')
  fireEvent.pointerUp(handle, { clientY: 66 }); expect(onReorder).not.toHaveBeenCalled()
})

test.each([['Clip: Headline', 1500, 3500], ['Trim start of Headline', 1500, 3000], ['Trim end of Headline', 1000, 3500]])(
  '%s retains horizontal editing, even across rows', (label, inMs, outMs) => {
    const { button, patch, onReorder } = setup(), clip = button(String(label))
    jest.spyOn(clip.closest('[data-kind]')!.parentElement!, 'getBoundingClientRect').mockReturnValue({ width: 500 } as DOMRect)
    fireEvent.pointerDown(clip, { clientX: 10 }); fireEvent.pointerMove(clip, { clientX: 60, clientY: 66 })
    fireEvent.pointerUp(clip, { clientX: 60, clientY: 66 })
    expect(patch.mock.calls).toEqual([['headline', { inMs, outMs }]]); expect(onReorder).not.toHaveBeenCalled()
  })

test('only the focusable list owns the tracks; its scroll keys do not nudge a selected layer', () => {
  const { button, handle, list } = setup()
  expect(list).toHaveAttribute('tabindex', '0')
  expect(list).toContainElement(handle)
  expect(list).not.toContainElement(button('Timeline · 3 tracks'))
  expect(list).not.toContainElement(screen.getByRole('slider', { name: 'Playhead (ms)' }))
  const host = jest.fn()
  // React listeners are delegated to the root, so observe at the document boundary.
  document.addEventListener('keydown', host)
  try {
    expect(fireEvent.keyDown(list, { key: 'ArrowDown' })).toBe(true) // native scrolling is not prevented
    expect(host).not.toHaveBeenCalled()
  } finally { document.removeEventListener('keydown', host) }
})

test('timeline zoom remains available in read-only mode without changing the playhead or document', () => {
  const { button, clock, doc, list, patch } = setup(false)
  act(() => clock.seek(1750))
  const zoom = screen.getByRole('slider', { name: 'Timeline zoom' })
  expect(zoom).toHaveValue('100'); expect(button('Zoom out timeline')).toBeDisabled()
  fireEvent.change(zoom, { target: { value: '400' } })
  expect(zoom).toHaveAttribute('aria-valuetext', '400%')
  expect(list).toHaveAttribute('data-zoomed'); expect(button('Zoom in timeline')).toBeDisabled()
  fireEvent.click(button('Zoom out timeline')); expect(zoom).toHaveValue('375')
  fireEvent.click(button('Timeline · 3 tracks')); expect(zoom).not.toBeInTheDocument()
  fireEvent.click(button('Timeline · 3 tracks'))
  expect(screen.getByRole('slider', { name: 'Timeline zoom' })).toHaveValue('375')
  const playhead = screen.getByRole('slider', { name: 'Playhead (ms)' })
  expect(playhead).toHaveValue('1750'); expect(playhead).toHaveAttribute('max', String(doc.durationMs))
  expect(patch).not.toHaveBeenCalled()
})

test('shelf drops use the rendered playhead axis, not the scrollport border box or a fixed label width', () => {
  const { list, doc, onShelfDrop } = setup()
  const axis = list.querySelector('div[aria-hidden="true"]')!
  jest.spyOn(axis, 'getBoundingClientRect').mockReturnValue({ left: 141, width: 530 } as DOMRect)
  jest.spyOn(list, 'getBoundingClientRect').mockReturnValue({ left: 11, width: 677 } as DOMRect)
  const drop = (x: number) => {
    const e = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: x })
    Object.defineProperty(e, 'dataTransfer', { value: { getData: (type: string) => type === shelfDragType ? 'handle' : '' } })
    fireEvent(list, e)
  }
  drop(406); drop(11); drop(687)
  expect(onShelfDrop.mock.calls).toEqual([['handle', doc.durationMs / 2], ['handle', 0], ['handle', doc.durationMs - 1]])
})

test('swiping names or clips need not reorder, change selection or commit a timing change', () => {
  const { button, handle, onReorder, patch, select } = setup()
  for (const label of ['Headline', 'Clip: Headline', 'Trim end of Headline']) {
    const item = button(label)
    const lane = item.closest('[data-kind]')?.parentElement
    if (lane) jest.spyOn(lane, 'getBoundingClientRect').mockReturnValue({ width: 500 } as DOMRect)
    fireEvent.pointerDown(item, { pointerType: 'touch', clientY: 8 })
    fireEvent.pointerMove(item, { pointerType: 'touch', clientY: 66, clientX: 3 })
    fireEvent.pointerCancel(item, { pointerType: 'touch' })
    fireEvent.pointerUp(item, { pointerType: 'touch', clientY: 66, clientX: 3 })
  }
  expect(patch).not.toHaveBeenCalled(); expect(select).not.toHaveBeenCalled(); expect(onReorder).not.toHaveBeenCalled()
  fireEvent.pointerDown(handle, { pointerType: 'touch', clientY: 8 }); fireEvent.pointerUp(handle, { pointerType: 'touch', clientY: 66 })
  expect(onReorder.mock.calls).toEqual([['headline', 'backdrop', 'after']])
})

test('dragging a grip at the edge scrolls only its list until release', () => {
  jest.useFakeTimers()
  try {
    const { list, handle, onReorder } = setup()
    Object.defineProperties(list, { clientHeight: { value: 100 }, scrollHeight: { value: 300 } })
    jest.spyOn(list, 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 110, left: 0, right: 500, height: 100 } as DOMRect)
    fireEvent.pointerDown(handle, { pointerType: 'touch', clientY: 30, clientX: 10 })
    fireEvent.pointerMove(handle, { pointerType: 'touch', clientY: 105, clientX: 10 })
    act(() => jest.advanceTimersByTime(60))
    const scrolled = list.scrollTop; expect(scrolled).toBeGreaterThan(0)
    fireEvent.pointerUp(handle, { pointerType: 'touch', clientY: 105, clientX: 10 })
    act(() => jest.advanceTimersByTime(60))
    expect(list.scrollTop).toBe(scrolled); expect(onReorder).toHaveBeenCalledTimes(1)
  } finally { jest.useRealTimers() }
})

test('keyboard reorder keeps the moved handle focused and reveals the row in the list', () => {
  const { handle, doc, list, rerenderTimeline } = setup()
  handle.focus()
  jest.spyOn(list, 'getBoundingClientRect').mockReturnValue({ top: 50, bottom: 130 } as DOMRect)
  jest.spyOn(handle.closest('[data-track-index]')!, 'getBoundingClientRect').mockReturnValue({ top: 110, bottom: 150 } as DOMRect)
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  const [back, middle, front] = doc.layers
  rerenderTimeline([back, front, middle])
  expect(handle).toHaveFocus(); expect(list.scrollTop).toBe(20)
})