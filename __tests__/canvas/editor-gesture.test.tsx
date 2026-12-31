import { createRef } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { TextEncoder } from 'node:util'
import { useRouter } from 'next/navigation'
import { CanvasEditor, type CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { createCanvasStarter, editCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { sampleCanvasLayer } from '@/lib/canvas/runtime'
import { CanvasUnknownOutcomeError } from '@/lib/canvas/transport'
import { EditorPageShell } from './editor-page-shell'

const id='75a70b20-d1bd-40a4-9b53-a58a24fb2aef',other='12871416-89e7-4490-8144-cd31aa7ab1ef'
const source=createCanvasStarter({title:'Geometry',width:1000,height:600})
const snap={id,title:'Geometry',html:source,version:4,head_version:4,archived_at:null,permissions:{edit:true,create:true,restore:true}}
const receipt=(n:number,canvas=id)=>({saved:true,changed:true,canvas_id:canvas,version:n,editor_path:`/canvas/${canvas}?version=${n}`})
const mockApi={getCanvas:jest.fn(),commandCanvas:jest.fn(),getCanvasOperation:jest.fn(),listCanvasVersions:jest.fn(),newCanvasOperationId:jest.fn(()=>id)}
jest.mock('@/app/components/canvas/CanvasFrame',()=>({CanvasFrame:()=> <div data-testid="frame"/>}))
jest.mock('@/app/context/WorkspaceAccessSnapshot',()=>({useWorkspaceAccessSnapshot:()=>({actor:'actor',siteId:'site'})}))
jest.mock('@/app/canvas/use-canvas-features',()=>({useCanvasFeatures:()=>({editor:true})}))
jest.mock('@/lib/canvas/transport/use-canvas-transport',()=>({useCanvasTransport:()=>mockApi}))
const historyItems=[4,2].map(version=>({version,producer:version===2?'agent':'editor',created_at:'2026-01-01T00:00:00Z',summary:`Revision ${version}`,change_kind:'edit'}))
beforeAll(()=>{
  Object.assign(globalThis,{TextEncoder,PointerEvent:MouseEvent})
  if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>other})
  Object.defineProperty(HTMLElement.prototype,'setPointerCapture',{configurable:true,value:jest.fn()})
})
beforeEach(()=>{
  sessionStorage.clear();jest.clearAllMocks()
  mockApi.getCanvas.mockImplementation(async(_id,v)=>v===2?{...snap,version:2,html:source.replaceAll('Geometry','Historical'),permissions:{edit:false,restore:true,create:true}}:snap)
  mockApi.listCanvasVersions.mockResolvedValue({items:historyItems,next_cursor:null})
})
test('actual editor handlers map screen deltas to one undoable layer edit; drag never saves mid-gesture',async()=>{
  const ref=createRef<CanvasEditorHandle>();const rect=jest.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:500,height:300} as DOMRect)
  try{
    render(<CanvasEditor canvasId={id} surface="embedded" detail="compact" ref={ref}/>);fireEvent.click(await screen.findByRole('radio',{name:'Headline'}))
    const x=Number((screen.getByLabelText('X (px)') as HTMLInputElement).value),move=screen.getByRole('button',{name:'Move Headline'})
    fireEvent.pointerDown(move,{button:0,clientX:100,clientY:100});fireEvent.pointerMove(move,{clientX:150,clientY:100})
    expect(ref.current!.isDirty()).toBe(false);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
    fireEvent.pointerUp(move,{clientX:150,clientY:100});expect(screen.getByLabelText('X (px)')).toHaveValue(x+100)
    fireEvent.click(screen.getByRole('button',{name:'Undo edit'}));expect(screen.getByLabelText('X (px)')).toHaveValue(x);expect(ref.current!.isDirty()).toBe(false)
    fireEvent.keyDown(screen.getByRole('region',{name:'Canvas editor'}),{key:'ArrowRight',shiftKey:true});expect(screen.getByLabelText('X (px)')).toHaveValue(x+10)
    fireEvent.keyDown(screen.getByLabelText('Title text'),{key:'Delete'});expect(screen.getByRole('button',{name:'Move Headline'})).toBeInTheDocument()
  }finally{rect.mockRestore()}
})
test('a click with jitter, cancelled capture or a selection change never commits a move',async()=>{
  const ref=createRef<CanvasEditorHandle>()
  const rect=jest.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:400,height:240} as DOMRect)
  try {
    render(<CanvasEditor canvasId={id} surface="embedded" detail="compact" ref={ref}/>)
    fireEvent.click(await screen.findByRole('radio',{name:'Headline'}))
    const move=screen.getByRole('button',{name:'Move Headline'})
    const start=()=>fireEvent.pointerDown(move,{button:0,clientX:100,clientY:100})
    const progress=(x:number)=>fireEvent.pointerMove(move,{clientX:x,clientY:100})
    const finish=(x:number)=>fireEvent.pointerUp(move,{clientX:x,clientY:100})
    start();progress(101);finish(101)
    expect(ref.current!.isDirty()).toBe(false)
    for(const stop of [fireEvent.pointerCancel,fireEvent.lostPointerCapture]){
      start();progress(180);stop(move);finish(180)
      expect(ref.current!.isDirty()).toBe(false)
    }
    start();progress(180);fireEvent.click(screen.getByRole('radio',{name:'Background'}));finish(180)
    expect(screen.getByLabelText('X (px)')).toHaveValue(0)
    expect(ref.current!.isDirty()).toBe(false);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
  } finally {rect.mockRestore()}
})

test('dragging a rotated layer updates only the pose at the playhead without baking an entrance',async()=>{
  const keys=[{t:0,x:0,rotate:25},{t:500,x:200,ease:'ease-in' as const},{t:500,y:0},{t:1500,rotate:80,w:130}]
  const html=editCanvasLayer(parseCanvasDocument(source),'headline',{keys,enter:'slide-up',enterMs:600})
  mockApi.getCanvas.mockResolvedValueOnce({...snap,html});mockApi.commandCanvas.mockResolvedValueOnce(receipt(5))
  const rect=jest.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:400,height:240} as DOMRect)
  try {
    render(<CanvasEditor canvasId={id} surface="page" detail="full"/>)
    fireEvent.click(await screen.findByRole('button',{name:'Headline'}))
    const slider=screen.getByLabelText('Playhead (ms)')
    fireEvent.change(slider,{target:{value:500}})
    const move=screen.getByRole('button',{name:'Move Headline'})
    expect(screen.getByRole('button',{name:'Resize Headline se'})).toBeEnabled()
    fireEvent.pointerDown(move,{button:0,clientX:140,clientY:110});fireEvent.pointerMove(move,{clientX:160,clientY:102})
    expect(mockApi.commandCanvas).not.toHaveBeenCalled()
    fireEvent.pointerUp(move,{clientX:160,clientY:102})
    expect(screen.queryByRole('alertdialog',{name:'Add a keyframe?'})).not.toBeInTheDocument()
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save now'})))
    expect(mockApi.commandCanvas).toHaveBeenCalledTimes(1)
    const before=parseCanvasDocument(html).layers[1],after=parseCanvasDocument(mockApi.commandCanvas.mock.calls[0][1].html).layers[1]
    expect(after.keys).toEqual([keys[0],{t:500,x:250,ease:'ease-in'},{t:500,y:-20},keys[3]])
    expect(sampleCanvasLayer(after,0)).toEqual(sampleCanvasLayer(before,0))
    expect(sampleCanvasLayer(after,500).y-sampleCanvasLayer(before,500).y).toBeCloseTo(-20)
  } finally {rect.mockRestore()}
})
test('resize, inspector and nudge ask for a new key; undo and seeking preserve the earlier pose',async()=>{
  const html=editCanvasLayer(parseCanvasDocument(source),'headline',{inMs:1000,outMs:3000})
  const before=parseCanvasDocument(html).layers[1]
  mockApi.getCanvas.mockResolvedValueOnce({...snap,html});mockApi.commandCanvas.mockResolvedValueOnce(receipt(5))
  const rect=jest.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({width:500,height:300} as DOMRect)
  try {
    render(<CanvasEditor canvasId={id} surface="page" detail="full"/>)
    fireEvent.click(await screen.findByRole('button',{name:'Headline'}));fireEvent.click(screen.getByRole('button',{name:'Inspect layer'}))
    const seek=(time:number)=>fireEvent.change(screen.getByLabelText('Playhead (ms)'),{target:{value:time}})
    const width=screen.getByLabelText('Width (px)'),angle=screen.getByLabelText('Rotation (degrees)'),x=screen.getByLabelText('X (px)')
    expect(width).toBeDisabled();seek(2000)
    const handle=screen.getByRole('button',{name:'Resize Headline e'})
    fireEvent.pointerDown(handle,{button:0,clientX:100,clientY:100});fireEvent.pointerUp(handle,{clientX:130,clientY:100})
    const prompt=()=>within(screen.getByRole('alertdialog',{name:'Add a keyframe?'}))
    const add=()=>fireEvent.click(prompt().getByRole('button',{name:'Add keyframe'}))
    expect(width).toHaveValue(before.w)
    expect(prompt().getByText(/00:02\.000/)).toBeVisible()
    add()
    expect(width).toHaveValue(before.w+60)
    fireEvent.change(angle,{target:{value:'30'}});fireEvent.blur(angle)
    add()
    fireEvent.keyDown(screen.getByRole('region',{name:'Canvas editor'}),{key:'ArrowRight',shiftKey:true})
    add()
    expect(x).toHaveValue(before.x+10)
    fireEvent.click(screen.getByRole('button',{name:'Undo edit'}));expect(x).toHaveValue(before.x);expect(angle).toHaveValue(30)
    fireEvent.click(screen.getByRole('button',{name:'Redo edit'}))
    seek(1000);expect(width).toHaveValue(before.w);expect(angle).toHaveValue(0);expect(x).toHaveValue(before.x)
    seek(1999);expect(width).toHaveValue(before.w);expect(angle).toHaveValue(0);expect(x).toHaveValue(before.x)
    seek(2000);expect(width).toHaveValue(before.w+60);expect(angle).toHaveValue(30);expect(x).toHaveValue(before.x+10)
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save now'})))
    const saved=parseCanvasDocument(mockApi.commandCanvas.mock.calls[0][1].html).layers[1]
    expect(saved).toMatchObject({inMs:1000,outMs:3000,x:before.x,w:before.w,rotate:0})
    expect(saved.keys).toEqual([{t:999,x:before.x,w:before.w,rotate:0},{t:1000,x:before.x+10,w:before.w+60,rotate:30}])
  } finally {rect.mockRestore()}
})

test('cancel leaves the draft untouched; the whole-clip choice changes only the edited property track',async()=>{
  const keys=[{t:500,x:150,rotate:20},{t:2500,x:250,opacity:.5}]
  const html=editCanvasLayer(parseCanvasDocument(source),'headline',{keys})
  mockApi.getCanvas.mockResolvedValueOnce({...snap,html});mockApi.commandCanvas.mockResolvedValueOnce(receipt(5))
  const ref=createRef<CanvasEditorHandle>()
  render(<CanvasEditor canvasId={id} surface="page" detail="full" ref={ref}/>)
  fireEvent.click(await screen.findByRole('button',{name:'Headline'}));fireEvent.click(screen.getByRole('button',{name:'Inspect layer'}))
  const seek=(time:number)=>fireEvent.change(screen.getByLabelText('Playhead (ms)'),{target:{value:time}})
  seek(1500)
  const x=screen.getByLabelText('X (px)'), propose=()=>{
    fireEvent.change(x,{target:{value:'320'}});fireEvent.keyDown(x,{key:'Enter'})
    return within(screen.getByRole('alertdialog',{name:'Add a keyframe?'}))
  }
  fireEvent.click(propose().getByRole('button',{name:'Cancel'}))
  expect(ref.current!.isDirty()).toBe(false);expect(x).toHaveValue(200);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
  propose();seek(1750)
  expect(screen.queryByRole('alertdialog',{name:'Add a keyframe?'})).not.toBeInTheDocument()
  expect(ref.current!.isDirty()).toBe(false);expect(x).toHaveValue(212.5)
  seek(1500)
  const dialog=propose()
  expect(dialog.getByText(/replaces existing keyframes for the edited properties only/)).toBeVisible()
  fireEvent.click(dialog.getByRole('button',{name:'Apply to whole clip'}))
  seek(0);expect(x).toHaveValue(320)
  seek(2500);expect(x).toHaveValue(320)
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save now'})))
  const saved=parseCanvasDocument(mockApi.commandCanvas.mock.calls[0][1].html).layers[1]
  expect(saved.keys).toEqual([{t:500,rotate:20},{t:2500,opacity:.5}])
})
test('history chooses exact snapshot, compares source and reconciles ambiguous clone without a second POST',async()=>{
  const copied=jest.fn();render(<CanvasEditor canvasId={id} surface="page" detail="full" onOpenCopy={copied}/>)
  fireEvent.mouseDown(await screen.findByRole('tab',{name:'Versions'}),{button:0})
  const revision=await screen.findByRole('button',{name:'Compare v2'})
  expect(revision.closest('tr')).toHaveTextContent('Agent')
  fireEvent.click(revision)
  expect(await screen.findByLabelText('Removed source')).toHaveTextContent('Historical')
  mockApi.commandCanvas.mockRejectedValueOnce(new CanvasUnknownOutcomeError(id));fireEvent.click(screen.getByRole('button',{name:'Make a copy of v2'}));const check=await screen.findByRole('button',{name:'Check operation status'})
  mockApi.getCanvasOperation.mockResolvedValueOnce(receipt(1,other));await act(async()=>fireEvent.click(check));expect(copied).toHaveBeenCalledWith(receipt(1,other));expect(mockApi.commandCanvas.mock.calls).toEqual([[id,{action:'clone_version',version:2,title:'Geometry (copy)'},id]])
})
test('compact page guards the Canvas parent link; discard clears selection without a POST',async()=>{
  const close=jest.fn(),push=jest.fn(),ref=createRef<CanvasEditorHandle>()
  jest.mocked(useRouter).mockReturnValue({...useRouter(),push})
  render(<EditorPageShell canvasId={id}><CanvasEditor ref={ref} canvasId={id} surface="page" detail="compact" onClose={close}/></EditorPageShell>)
  fireEvent.click(await screen.findByRole('radio',{name:'Headline'}))
  expect(screen.queryByRole('button',{name:'Close editor'})).not.toBeInTheDocument()
  const link=screen.getByRole('link',{name:'Canvas'}),field=screen.getByLabelText('Title text')
  fireEvent.change(field,{target:{value:'Do not save'}});fireEvent.blur(field)
  fireEvent.click(link);expect(screen.getByRole('alertdialog')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  expect(push).not.toHaveBeenCalled();expect(field).toHaveValue('Do not save')
  fireEvent.click(link);fireEvent.click(screen.getByRole('button',{name:'Discard and continue'}))
  expect(push.mock.calls).toEqual([['/canvas']]);expect(close).not.toHaveBeenCalled();expect(ref.current!.getSelection()?.hint.selection).toEqual([]);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})
test('inspect a helper-free insertion diff before committing',async()=>{
  mockApi.getCanvas.mockResolvedValueOnce({...snap,html:'<body><article>Preserve all of me</article></body>'});const ref=createRef<CanvasEditorHandle>();render(<CanvasEditor ref={ref} canvasId={id} surface="page" detail="full"/>)
  fireEvent.mouseDown(await screen.findByRole('tab',{name:'Insert'}),{button:0});fireEvent.click(screen.getByRole('button',{name:'Add title'}));expect(ref.current!.isDirty()).toBe(false);expect(screen.getByRole('dialog',{name:'Review source changes'})).toBeInTheDocument();expect(mockApi.commandCanvas).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Apply changes'}));expect(ref.current!.isDirty()).toBe(true);mockApi.commandCanvas.mockResolvedValueOnce(receipt(5));await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save now'})))
  const html=mockApi.commandCanvas.mock.calls[0][1].html;expect(html).toContain('<article>Preserve all of me</article>');expect(parseCanvasDocument(html).layers).toHaveLength(1)
})