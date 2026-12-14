import { act, fireEvent, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { CanvasInspector } from '@/app/components/canvas/editor/CanvasInspector'
import { CanvasClock } from '@/app/components/canvas/editor/clock'
import type { CanvasDraftSession } from '@/app/components/canvas/editor/draft-session'
import type { CanvasLayer } from '@/lib/canvas/model-types'
import type { CanvasPresetShape } from '@/lib/canvas/preset-shape'

const title: CanvasLayer = {
  id: 'title', name: 'Headline', kind: 'text', tag: 'div', editable: true, locked: false,
  hidden: false, diagnostics: [], elements: [], attrs: {}, style: {}, text: 'Hello',
  range: {start: 0, end: 0}, textRange: null, mediaOffsetMs: 0, keys: [], inMs: 100, outMs: 900,
  x: 0, y: 10, w: 240, h: 60, rotate: 0, opacity: 1,
}

function inspect(overrides: Partial<CanvasLayer> = {}, compact = false, editable = true, shape?: CanvasPresetShape) {
  const patch = jest.fn(), onPoseEdit = jest.fn(), report = jest.fn(), clock = new CanvasClock()
  clock.seek(overrides.inMs ?? title.inMs)
  const session = {editable, setBuffer: jest.fn(), clearBuffer: jest.fn()} as unknown as CanvasDraftSession
  render(<CanvasInspector layer={{...title, ...overrides}} {...{compact, session, patch, onPoseEdit, clock, report, shape}} />)
  return {patch, onPoseEdit, clock, report}
}

test('paired geometry fields retain buffered numeric edits and typography choices patch styles', () => {
  const {patch,onPoseEdit} = inspect()
  const width = within(screen.getByRole('region', {name: 'Size'})).getByRole('spinbutton', {name:'Width (px)'})
  fireEvent.change(width, {target: {value: '160'}})
  expect(onPoseEdit).not.toHaveBeenCalled()
  fireEvent.keyDown(width, {key: 'Escape'})
  expect(width).toHaveValue(240)
  fireEvent.change(width, {target: {value: '320'}})
  fireEvent.blur(width)
  expect(onPoseEdit).toHaveBeenCalledWith(100,{w:320},width)
  const alignment = within(screen.getByRole('region', {name: 'Typography'})).getByLabelText('Alignment')
  expect(within(alignment).getByLabelText('Align left')).toHaveAttribute('aria-checked','true')
  fireEvent.click(within(alignment).getByLabelText('Align center'))
  expect(patch).toHaveBeenCalledWith({style: {'text-align': 'center'}})
})

test('compact text inspector retains basic controls but omits advanced sections', () => {
  inspect({}, true)
  for (const label of ['Title text', 'X (px)', 'Y (px)', 'Width (px)', 'Height (px)', 'Font size (px)', 'Text color']) {
    expect(screen.getByLabelText(label)).toBeEnabled()
  }
  for (const label of ['Layer name', 'Opacity', 'Rotation (degrees)', 'Background', 'Alignment', 'Clip start (ms)', 'Animate property']) {
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument()
  }
})

test('Transform follows the playhead, edits before transitions, and leaves clip-wide styles alone', () => {
  const {patch,onPoseEdit,clock}=inspect({keys:[{t:400,x:80,opacity:0.6}],attrs:{'data-enter':'fade','data-enter-ms':'400'}})
  const opacity=screen.getByRole('spinbutton',{name:'Opacity'}), x=screen.getByRole('spinbutton',{name:'X (px)'})
  act(()=>clock.seek(300))
  expect(x).toHaveValue(40);expect(opacity).toHaveValue(80);expect(patch).not.toHaveBeenCalled()
  fireEvent.change(opacity,{target:{value:'40'}});fireEvent.keyDown(opacity,{key:'Enter'})
  expect(onPoseEdit).toHaveBeenCalledWith(300,{opacity:0.4},opacity)
  const fill=screen.getByLabelText('Background');fireEvent.change(fill,{target:{value:'red'}});fireEvent.blur(fill)
  expect(patch).toHaveBeenLastCalledWith({style:{background:'red'}})
  act(()=>clock.seek(title.outMs));expect(x).toBeDisabled();expect(fill).toBeEnabled()
  act(()=>clock.seek(title.inMs-1));expect(opacity).toBeDisabled()
})

test('media fit is editable and selecting a key seeks relative to the clip', () => {
  const {patch, clock} = inspect({kind: 'video', keys: [{t: 0, x: 0}, {t: 200, x: 90}]})
  fireEvent.change(screen.getByLabelText('Media fit'), {target: {value: 'cover'}})
  expect(patch).toHaveBeenCalledWith({fit: 'cover'})
  fireEvent.click(screen.getByText('Keyframes (2)'))
  fireEvent.change(screen.getByLabelText('Selected keyframe'), {target: {value: '1'}})
  expect(clock.get().time).toBe(300)
  expect(screen.getByLabelText('Key X (px)')).toHaveValue(90)
  const crop = within(screen.getByRole('group', {name:'Crop positions'}))
  expect(crop.getByRole('button', {name:'Center'})).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(crop.getByRole('button', {name:'Bottom right'}))
  expect(patch).toHaveBeenLastCalledWith({style:{'object-position':'100% 100%'}})
})

test('a triangle edits its SVG fill, not its layer background or media fit', () => {
  const {patch} = inspect({kind:'svg', name:'Accent'}, false, true, {type:'polygon', sides:3, fill:'#f7b767'})
  expect(screen.getByText('Triangle')).toBeInTheDocument()
  expect(screen.queryByLabelText('Media fit')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Shape fill')).toHaveValue('#f7b767')
  fireEvent.click(screen.getByRole('button', {name:'Edit shape fill'}))
  let panel = within(screen.getByRole('dialog', {name:'Edit shape fill'}))
  fireEvent.click(panel.getByRole('button', {name:'Violet'}))
  expect(panel.getByLabelText('Color value')).toHaveValue('#bc93fb')
  expect(patch).not.toHaveBeenCalled()
  fireEvent.click(panel.getByRole('button', {name:'Cancel'}))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name:'Edit shape fill'}))
  panel = within(screen.getByRole('dialog', {name:'Edit shape fill'}))
  expect(panel.getByLabelText('Color value')).toHaveValue('#f7b767')
  fireEvent.change(panel.getByLabelText('Color value'), {target:{value:'linear-gradient(red, blue)'}})
  fireEvent.click(panel.getByRole('button', {name:'Apply color'}))
  expect(panel.getByRole('alert')).toHaveTextContent('Enter a solid color')
  fireEvent.click(panel.getByRole('button', {name:'Sky'}))
  fireEvent.click(panel.getByRole('button', {name:'Apply color'}))
  expect(patch.mock.calls).toEqual([[{shapeFill:'#38bdf8'}]])
})

test('layer opacity slider commits at the current playhead and is disabled during playback', () => {
  const {onPoseEdit, clock} = inspect()
  act(() => clock.seek(300))
  const styles = within(screen.getByRole('region', {name:'Styles'}))
  const control = within(styles.getByRole('group', {name:'Opacity'}))
  expect(control.getByText('Opacity', {selector:'span'})).toBeVisible()
  expect(control.getByRole('spinbutton', {name:'Opacity'})).toHaveValue(100)
  const slider = control.getByRole('slider', {name:'Opacity slider'})
  fireEvent.input(slider, {target:{value:'70'}})
  expect(onPoseEdit).not.toHaveBeenCalled()
  fireEvent.change(slider, {target:{value:'70'}})
  expect(onPoseEdit).toHaveBeenCalledWith(300,{opacity:0.7},slider)
  act(() => { clock.setDuration(1000); clock.play() })
  expect(slider).toBeDisabled()
  act(() => clock.pause())
})

test('box fill and shadow color write only their respective style properties', () => {
  const {patch} = inspect({kind:'box', attrs:{'data-effect':'shadow'}, style:{'background-color':'blue'}})
  const fill = screen.getByLabelText('Fill')
  expect(fill).toHaveValue('blue')
  fireEvent.change(fill, {target:{value:'red'}})
  fireEvent.blur(fill)
  expect(patch).toHaveBeenLastCalledWith({style:{'background-color':'red'}})
  const radius = screen.getByRole('textbox',{name:'Corner radius'})
  fireEvent.change(radius, {target:{value:'8px'}})
  fireEvent.keyDown(radius, {key:'Enter'})
  expect(patch).toHaveBeenLastCalledWith({style:{'border-radius':'8px'}})
  fireEvent.click(screen.getByText('Effects', {exact:true}))
  fireEvent.click(screen.getByRole('button', {name:'Edit shadow color'}))
  const picker = within(screen.getByRole('dialog', {name:'Edit shadow color'}))
  fireEvent.click(picker.getByRole('button', {name:'Ink'}))
  fireEvent.click(picker.getByRole('button', {name:'Apply color'}))
  expect(patch).toHaveBeenLastCalledWith({style:{'--shadow-color':'#111827'}})
})

test.each([[true, true], [false, false]])('color launchers respect lock=%s and editable=%s', (locked, editable) => {
  inspect({locked}, false, editable)
  expect(screen.getByRole('button', {name:'Edit text color'})).toBeDisabled()
  expect(screen.getByRole('button', {name:'Edit background'})).toBeDisabled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test.each([[true, true], [false, false]])('audio controls respect lock=%s and editable=%s', (locked, editable) => {
  inspect({kind: 'audio', locked}, false, editable)
  expect(screen.queryByLabelText('Width (px)')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Media offset (ms)')).toBeDisabled()
})