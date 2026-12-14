import { createRef } from 'react'
import { randomUUID } from 'node:crypto'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { TextEncoder } from 'node:util'
import { CanvasEditor, type CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { shelfDragType } from '@/app/components/canvas/editor/shelf-drag'
import { createCanvasStarter, parseCanvasDocument } from '@/lib/canvas/document'

const canvasId = 'a0000000-0000-4000-8000-000000000001'
const source = createCanvasStarter({ title: 'Shelf', width: 1000, height: 600, duration_ms: 5000 })
const head = { id: canvasId, title: 'Shelf', html: source, head_version: 2, version: 2, permissions: { edit: true } }
const mockApi = { getCanvas: jest.fn(), commandCanvas: jest.fn(), newCanvasOperationId: randomUUID, getCanvasOperation: jest.fn() }
jest.mock('@/app/components/canvas/CanvasFrame', () => ({ CanvasFrame: () => <div/> }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor: 'actor', siteId: 'site' }) }))
jest.mock('@/app/canvas/use-canvas-features', () => ({ useCanvasFeatures: () => ({ editor: true }) }))
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => mockApi }))

beforeAll(() => { Object.assign(globalThis, { TextEncoder }); if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID }) })
beforeEach(() => {
  jest.clearAllMocks(); sessionStorage.clear(); mockApi.getCanvas.mockResolvedValue(head)
  mockApi.commandCanvas.mockImplementation(async (_id:string, cmd:{html:string;expected_version:number})=>{
    const version=cmd.expected_version+1
    mockApi.getCanvas.mockResolvedValue({...head,html:cmd.html,head_version:version,version})
    return {canvas_id:canvasId,version,changed:true,saved:true,editor_path:`/canvas/${canvasId}?version=${version}`}
  })
})
function transfer() {
  const data = new Map<string,string>()
  return { setData: (k:string,v:string) => data.set(k,v), getData: (k:string) => data.get(k) ?? '', get types() { return [...data.keys()] } }
}
function drop(node: Element, data: ReturnType<typeof transfer>, x:number, y:number) {
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(event, 'dataTransfer', { value: data }); fireEvent(node, event)
}
const button = (name:string) => screen.getByRole('button',{name})
const tab = (name:string) => fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0})
async function mount(pinned = false) {
  const ref = createRef<CanvasEditorHandle>()
  render(<CanvasEditor ref={ref} surface="page" detail="full" canvasId={canvasId} version={pinned ? 2 : undefined}/>)
  await screen.findByRole('region',{name:'Track list'}); tab('Insert'); return ref
}

test.each(['Design','Preview'])('a local block drops once on the scaled %s viewer, at the playhead, as one undoable edit', async mode => {
  const ref = await mount(); tab(mode)
  fireEvent.change(screen.getByLabelText('Playhead (ms)'),{target:{value:'1700'}})
  const tile=button('Add box'), data=transfer(); fireEvent.dragStart(tile,{dataTransfer:data})
  const surface=screen.getByRole('region',{name:'Drop on composition'})
  expect(data.types).toEqual([shelfDragType]); expect(data.getData(shelfDragType)).toMatch(/^[\da-f-]{36}$/i)
  expect(ref.current!.isDirty()).toBe(false)
  jest.spyOn(surface,'getBoundingClientRect').mockReturnValue({left:50,top:80,width:500,height:300} as DOMRect)
  drop(surface,data,150,200)
  expect(screen.queryByRole('region',{name:'Drop on composition'})).toBeNull()
  const list=within(screen.getByRole('region',{name:'Track list'})); expect(list.getByRole('button',{name:'Box',pressed:true})).toBeVisible()
  fireEvent.click(button('Undo edit')); expect(ref.current!.isDirty()).toBe(false); expect(list.queryByRole('button',{name:'Box'})).toBeNull()
  fireEvent.click(button('Redo edit')); await act(async()=>{ await ref.current!.flush() })
  const layers=parseCanvasDocument(mockApi.commandCanvas.mock.calls[0][1].html).layers.filter(l=>l.kind==='box'&&l.name==='Box')
  expect(layers).toHaveLength(1); expect(layers[0]).toMatchObject({x:200,y:240,inMs:1700})
})

test('cancelled and foreign drag handles cannot become layers',async()=>{
  const ref=await mount(), tile=button('Add title'), list=screen.getByRole('region',{name:'Track list'})
  const axis=list.querySelector('div[aria-hidden="true"]')!
  jest.spyOn(axis,'getBoundingClientRect').mockReturnValue({left:40,width:500} as DOMRect)
  const cancelled=transfer();fireEvent.dragStart(tile,{dataTransfer:cancelled});fireEvent.dragEnd(tile,{dataTransfer:cancelled});drop(list,cancelled,160,0)
  const next=transfer();fireEvent.dragStart(tile,{dataTransfer:next});drop(list,cancelled,160,0);drop(list,next,160,0)
  expect(ref.current!.isDirty()).toBe(false);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})

test('pinned revision shows the palette with no edit or drop targets',async()=>{
  const ref=await mount(true), tile=button('Add title'), data=transfer()
  expect(tile).toBeDisabled(); expect(tile).toHaveAttribute('draggable','false')
  fireEvent.click(tile); fireEvent.dragStart(tile,{dataTransfer:data});expect(data.types).toEqual([])
  expect(screen.queryByRole('region',{name:'Drop on composition'})).toBeNull(); expect(ref.current!.isDirty()).toBe(false)
})