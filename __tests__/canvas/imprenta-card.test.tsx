import React, { useMemo, useRef, useState } from 'react'
import '@testing-library/jest-dom'
import { randomUUID } from 'node:crypto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CanvasCard } from '@/app/components/agents/imprenta-panel/canvas-card'
import { CanvasCardSession } from '@/app/components/agents/imprenta-panel/canvas-card-session'
import { CanvasRunUnknown } from '@/app/components/agents/imprenta-panel/canvas-run'
import { imprentaSettingsForClonedType } from '@/app/components/agents/imprenta-panel/node-helpers'
import { isValidPublishContentOrContextSource } from '@/app/components/agents/imprenta-publish-context'
import { ImprentaPersistenceBarrier } from '@/app/lib/imprenta-persistence-barrier'
import type { InstanceNode } from '@/app/types/instance-nodes'
import type { CanvasEditorProps, CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import type { ImprentaNodeCardProps } from '@/app/components/agents/imprenta-panel/card-types'
import type { ImprentaCanvasAssistantSlot } from '@/app/components/agents/imprenta-panel/canvas-assistant-host'

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const mockId=id(5), actor=id(1),site=id(2),instance=id(3),nodeId=id(4)
const receipt=(version:number)=>({saved:true as const,changed:true,canvas_id:mockId,version,editor_path:`/canvas/${mockId}?version=${version}`})
const base:InstanceNode={id:nodeId,site_id:site,instance_id:instance,user_id:actor,type:'generate-canvas',status:'pending',settings:{},
  prompt:{text:'Delay the headline'},result:{},parent_instance_log_id:null,parent_node_id:null,original_node_id:null,updated_at:'today',created_at:'today'}
let mockFlags={editor:true,assistant:true},mockLayer='Headline', mockMounts=0,mockDirty=false,mockFail=false
let mockHold: Promise<void>|undefined,writeHold:Promise<void>|undefined,failTarget=false,graph=true
let node:InstanceNode, writes:Record<string,unknown>[], pending:(()=>void)|undefined, barrier:ImprentaPersistenceBarrier
const mockSend=jest.fn(),mockFlush=jest.fn(),mockGet=jest.fn(),mockReceive=jest.fn()
jest.mock('@/app/components/agents/imprenta-panel/canvas-result-preview',()=>({CanvasResultPreview:({version}:{version:number})=><p>Generated preview v{version}</p>}))
jest.mock('@/app/canvas/use-canvas-features',()=>({useCanvasFeatures:()=>mockFlags}))
jest.mock('@/app/components/screen-assistant/use-screen-assistant-access',()=>({useScreenAssistantAccess:()=>mockFlags.assistant?{actorId:actor,siteId:site}:null}))
jest.mock('@/lib/canvas/transport/use-canvas-transport',()=>({useCanvasTransport:()=>({getCanvas:mockGet})}))
jest.mock('@/app/components/agents/imprenta-panel/canvas-run',()=>({...jest.requireActual('@/app/components/agents/imprenta-panel/canvas-run'),runCanvasCard:(...args:unknown[])=>mockSend(...args)}))
jest.mock('@/app/components/canvas/CanvasPicker',()=>({CanvasPicker:(p:{onOpenChange:(v:boolean)=>void;onSelect:(c:unknown)=>void;initialAction?:string})=>
  <div role="dialog" aria-label={p.initialAction==='new'?'Create Canvas':'Choose original'}><button onClick={()=>{p.onSelect({canvasId:mockId,version:2,title:'Card Canvas'});p.onOpenChange(false)}}>Confirm target</button></div>}))
jest.mock('@/app/components/canvas/CanvasEditor',()=>{
  const React=jest.requireActual<typeof import('react')>('react')
  return {CanvasEditor:React.forwardRef<CanvasEditorHandle,CanvasEditorProps>(function FakeEditor(p,ref){
    const v=React.useRef(p.version??p.initialHeadVersion??2)
    const selection=():CanvasEditorSelection=>({label:mockLayer,hint:{schema_version:1,screen_key:'contentCreator',resource:{kind:'canvas',id:p.canvasId,version:v.current},
      selection:mockLayer?[{kind:'layer',id:mockLayer.toLowerCase()}]:[],view:{mode:'design',playhead_ms:1250}}})
    const initial=React.useRef({notify:p.onSelectionChange,selection})
    React.useEffect(()=>{const first=initial.current;mockMounts++;first.notify?.(first.selection());return ()=>first.notify?.(null)},[])
    React.useImperativeHandle(ref,()=>({isDirty:()=>mockDirty,getSelection:selection,discard:()=>{mockDirty=false;mockLayer='';return true},
      clearSelection:()=>{mockLayer='';p.onSelectionChange?.(selection())},flush:async()=>receipt(v.current),receiveReceipt:mockReceive,
      flushSelection:async s=>{mockFlush(s);await mockHold;if(mockFail)throw new Error('Save failed');if(mockDirty){mockDirty=false;v.current++;p.onSaved?.(receipt(v.current))}
        return {...s,hint:{...s.hint,resource:{kind:'canvas',id:p.canvasId,version:v.current}}}}}))
    return <div aria-label="Editor session"><span>{p.version?`Pinned v${p.version}`:p.detail}</span>
      <button onClick={p.onEditMode}>Edit mode</button>{p.onClose&&<button onClick={p.onClose}>Done</button>}
      {p.onEditLatest&&<button onClick={p.onEditLatest}>Edit latest</button>}</div>
  })}
})

const withTarget={...base,settings:{canvas_target:{canvas_id:mockId,base_version:2}}}
function Harness({initial=withTarget,who=actor,pane}:{initial?:InstanceNode;who?:string;pane?:ImprentaCanvasAssistantSlot}) {
  const [row,set]=useState<InstanceNode>(initial), [active,select]=useState(false)
  const store=useMemo(()=>new CanvasCardSession(who,site,instance),[who]);node=row
  const current=useRef(row);current.current=row
  const actions={setNodes:(fn:(rows:InstanceNode[])=>InstanceNode[])=>set(r=>fn([r])[0]),trackNodeSave:barrier.track.bind(barrier),
    waitForCanvasNode:async()=>{await barrier.wait(nodeId);if(!graph)throw new Error('Graph is stale');return current.current}}
  const db={from:()=>({update:(update:Pick<InstanceNode,'settings'>)=>{writes.push(update);const q={eq:()=>q,select:()=>q,maybeSingle:async()=>{
    await writeHold;return failTarget?{data:null,error:null}:{data:{id:nodeId,settings:update.settings,updated_at:'later'},error:null}}};return q}})}
  return <div data-imprenta-editable-node={nodeId}><textarea data-node-prompt defaultValue={row.prompt.text} aria-label="Node prompt"/>
    <CanvasCard node={row} canvasCards={store} actions={actions as unknown as ImprentaNodeCardProps['actions']} supabase={db as ImprentaNodeCardProps['supabase']}
      isActiveEditor={active} renderAssistant={pane} activateEditor={id=>store.beforeSwitch(id,()=>select(!!id))}/></div>
}
beforeAll(()=>Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:randomUUID}))
beforeEach(()=>{jest.clearAllMocks();mockMounts=0;mockLayer='Headline';mockDirty=mockFail=failTarget=false;graph=true;sessionStorage.clear();writes=[]
  mockFlags={editor:true,assistant:true};mockHold=writeHold=undefined;pending=undefined;barrier=new ImprentaPersistenceBarrier();mockSend.mockImplementation(async input=>({text:'Which title?',resource:input.screen_context.resource}))})
const button=(name:string|RegExp)=>screen.getByRole('button',{name})
const quick=async()=>{fireEvent.click(button(/Quick edit/));await screen.findByText('compact')}
test('Quick edit cannot retire a pending generation; its receipt becomes the pinned preview',async()=>{
  let finish!:()=>void
  mockSend.mockImplementationOnce(async input=>{
    await new Promise<void>(resolve=>{finish=resolve})
    return {text:'',resource:input.screen_context.resource,receipt:receipt(3)}
  })
  render(<Harness/>);fireEvent.click(button('Generate canvas'))
  await waitFor(()=>expect(mockSend).toHaveBeenCalledTimes(1))
  expect(button(/Quick edit/)).toBeDisabled();fireEvent.click(button(/Quick edit/))
  expect(mockMounts).toBe(0);expect(sessionStorage.length).toBe(1)
  await act(async()=>finish());await screen.findByText('Generated preview v3');expect(sessionStorage.length).toBe(0)
})
test('a retired mount leaves the locator available for reconciliation when its response arrives late',async()=>{
  let finish!:()=>void
  mockSend.mockImplementationOnce(async input=>{
    await new Promise<void>(resolve=>{finish=resolve})
    return {text:'',resource:input.screen_context.resource,receipt:receipt(3)}
  })
  const view=render(<Harness/>);fireEvent.click(button('Generate canvas'))
  await waitFor(()=>expect(mockSend).toHaveBeenCalledTimes(1));view.unmount()
  await act(async()=>finish());render(<Harness/>)
  expect(button('Check run status')).toBeEnabled();expect(button('Generate canvas')).toBeDisabled()
})
test('closing despite a failed selection check discards only the clean chip, not unsaved edits',async()=>{
  render(<Harness/>);await quick();mockFail=true;mockDirty=true
  fireEvent.click(button('Close Canvas'));fireEvent.click(button('Save and continue'))
  await screen.findByRole('alert');expect(screen.getByText('compact')).toBeVisible();expect(mockDirty).toBe(true)
  fireEvent.click(button('Cancel'));mockDirty=false;fireEvent.click(button('Close Canvas'))
  await waitFor(()=>expect(screen.queryByText('compact')).toBeNull())
  expect(screen.getByText('Target: whole Canvas')).toBeVisible();expect(mockSend).not.toHaveBeenCalled()
})
test('edits made while close is checking the selection are not dismissed on verification failure',async()=>{
  render(<Harness/>);await quick();mockFail=true;mockHold=new Promise<void>(resolve=>{pending=resolve})
  fireEvent.click(button('Close Canvas'));expect(mockFlush).toHaveBeenCalledTimes(1)
  mockDirty=true;await act(async()=>pending!())
  await screen.findByRole('alert');expect(screen.getByText('compact')).toBeVisible();expect(mockDirty).toBe(true)
})
test('a new Canvas becomes a pinned preview after generation; Edit expands the same document at its latest head',async()=>{
  render(<Harness initial={base}/>);fireEvent.click(button('New canvas'))
  fireEvent.click(await screen.findByRole('button',{name:'Confirm target'}));await screen.findByText('compact')
  mockSend.mockResolvedValueOnce({text:'',resource:{kind:'canvas',id:mockId,version:2},receipt:receipt(3)})
  fireEvent.click(button('Generate canvas'));await screen.findByText('Generated preview v3')
  expect(mockSend).toHaveBeenCalledTimes(1);expect(screen.queryByText('compact')).toBeNull()
  mockGet.mockResolvedValueOnce({id:mockId,head_version:4,permissions:{edit:true},archived_at:null})
  fireEvent.click(button('Edit'));await screen.findByText('full');expect(mockGet).toHaveBeenCalledWith(mockId)
  expect(node.settings.canvas_target).toEqual({canvas_id:mockId,base_version:4})
  expect(node.result.canvas).toEqual({canvas_id:mockId,version:3})
  fireEvent.click(button('Close Canvas'));await screen.findByText('Generated preview v3')
})
test('unbound picker (original or new) stores only an acknowledged reference; switch detail on one session and focus Ask without sending',async()=>{
  render(<Harness initial={base}/>);expect(screen.queryByRole('button',{name:'Generate canvas'})).toBeNull()
  fireEvent.click(button('New canvas'));await screen.findByRole('dialog',{name:'Create Canvas'});expect(writes).toEqual([])
  fireEvent.click(button('Confirm target'));await screen.findByText('compact');expect(writes).toEqual([{settings:{canvas_target:{canvas_id:mockId,base_version:2}}}])
  fireEvent.click(button('Edit mode'));expect(screen.getByText('full')).toBeVisible();fireEvent.click(button('Done'));expect(mockMounts).toBe(1)
  fireEvent.click(button('Ask node'));expect(screen.getByRole('textbox')).toHaveFocus();expect(mockSend).not.toHaveBeenCalled();expect(mockFlush).not.toHaveBeenCalled()
})
test('Run freezes one selection before awaits; waits for the dirty Canvas, binding and prompt before dispatch',async()=>{
  render(<Harness/>);await quick();mockDirty=true;mockHold=new Promise<void>(ok=>{pending=ok});let commit!:()=>void, savePrompt!:()=>void
  writeHold=new Promise<void>(ok=>{commit=ok});const promptSave=new Promise<void>(ok=>{savePrompt=ok});void barrier.track(nodeId,promptSave,'prompt')
  fireEvent.click(button('Generate canvas'));expect(mockFlush.mock.calls[0][0].label).toBe('Headline');mockLayer='Photo';expect(mockSend).not.toHaveBeenCalled()
  await act(async()=>pending!());await waitFor(()=>expect(writes).toHaveLength(1));expect(writes[0]).toMatchObject({settings:{canvas_target:{canvas_id:mockId,base_version:3}}})
  expect(mockSend).not.toHaveBeenCalled();await act(async()=>commit());expect(mockSend).not.toHaveBeenCalled();await act(async()=>savePrompt())
  await screen.findByText('Which title?');expect(mockSend).toHaveBeenCalledTimes(1)
  expect(mockSend.mock.calls[0][0]).toMatchObject({message:base.prompt.text,instance_node_id:nodeId,screen_context:{selection:[{kind:'layer',id:'headline'}],resource:{version:3},view:{playhead_ms:1250}}})
  expect(node.result).toEqual({})
})
test('embedded assistant and Run sample the same object and playhead; an old pane cannot freeze again after close',async()=>{
  const pane=jest.fn<ReturnType<ImprentaCanvasAssistantSlot>,Parameters<ImprentaCanvasAssistantSlot>>(p=><div>{p.children}</div>)
  render(<Harness pane={pane}/>);await quick();fireEvent.click(button('Edit mode'));const host=pane.mock.calls.at(-1)![0]
  expect(host).toMatchObject({enabled:true,detail:'full',actorId:actor,siteId:site,instanceId:instance,instanceNodeId:nodeId,canvasId:mockId,readOnly:false});expect(mockMounts).toBe(1)
  const frozen=await host.freezeBeforeSend();expect(mockSend).not.toHaveBeenCalled();expect(frozen.label).toBe('Headline')
  fireEvent.click(button('Generate canvas'));await screen.findByText('Which title?');expect(mockSend.mock.calls[0][0].screen_context).toEqual(frozen.hint)
  fireEvent.click(button('Close Canvas'));await waitFor(()=>expect(screen.queryByText('full')).toBeNull());await expect(host.freezeBeforeSend()).rejects.toThrow(/changed/)
})
test.each(['editor','target','graph','prompt'])('no start on %s barrier failure; prompt retained',async failure=>{
  render(<Harness/>);await quick();mockDirty=true;mockFail=failure==='editor';failTarget=failure==='target';graph=failure!=='graph'
  if(failure==='prompt')await barrier.track(nodeId,Promise.resolve({error:new Error('Prompt failed')}),'prompt')
  fireEvent.click(button('Generate canvas'));await screen.findByRole('alert');expect(mockSend).not.toHaveBeenCalled();expect(screen.getByRole('textbox')).toHaveValue(base.prompt.text)
})
test('Save/Discard/Cancel guards a card switch; clean close hands a local revision-scoped chip to the prompt and clear is explicit',async()=>{
  render(<Harness/>);await quick();mockDirty=true;fireEvent.click(button('Choose canvas'));expect(screen.getByRole('alertdialog')).toBeVisible()
  fireEvent.click(button('Cancel'));expect(screen.getByText('compact')).toBeVisible();expect(mockDirty).toBe(true)
  mockDirty=false;fireEvent.click(button('Close Canvas'));await waitFor(()=>expect(screen.queryByText('compact')).toBeNull())
  expect(screen.getByText('Using selection: Headline · 00:01.250')).toBeVisible();expect(writes).toEqual([]);fireEvent.click(button('Generate canvas'));await screen.findByText('Which title?')
  expect(mockSend.mock.calls[0][0].screen_context.selection).toEqual([{kind:'layer',id:'headline'}]);fireEvent.click(button('Clear selection'));expect(screen.getByText('Target: whole Canvas')).toBeVisible()
  await quick();mockDirty=true;fireEvent.click(button('Choose canvas'));fireEvent.click(button('Discard and continue'));await screen.findByRole('dialog',{name:'Choose original'});expect(mockDirty).toBe(false)
})
test('a late flush after actor retirement never starts a run in the new session; assistant flag off does not disable editing',async()=>{
  const view=render(<Harness/>);await quick();mockHold=new Promise<void>(ok=>{pending=ok});fireEvent.click(button('Generate canvas'));mockFlags={editor:true,assistant:false};view.rerender(<Harness who={id(7)}/>);
  await act(async()=>pending!());expect(mockSend).not.toHaveBeenCalled();expect(screen.queryByText(/Using selection/)).toBeNull();expect(button(/Quick edit/)).toBeEnabled();expect(screen.queryByRole('button',{name:'Generate canvas'})).toBeNull()
})
test('losing private assistant access retires the answer without unmounting the active editor or restoring old prose later',async()=>{
  const view=render(<Harness/>);await quick();fireEvent.click(button('Generate canvas'));await screen.findByText('Which title?')
  mockFlags={editor:true,assistant:false};view.rerender(<Harness/>);expect(screen.queryByText('Which title?')).toBeNull();expect(screen.getByText('compact')).toBeVisible()
  mockFlags={editor:true,assistant:true};view.rerender(<Harness/>);expect(button('Generate canvas')).toBeEnabled();expect(screen.queryByText('Which title?')).toBeNull();expect(mockMounts).toBe(1)
})
test('unknown run survives full remount; only explicit reference-only status may recover the same request and exact revision',async()=>{
  mockSend.mockRejectedValueOnce(new CanvasRunUnknown()).mockResolvedValueOnce({text:'',resource:{kind:'canvas',id:mockId,version:2},receipt:receipt(3)})
  const view=render(<Harness/>);fireEvent.click(button('Generate canvas'));await screen.findByRole('alert');const requestId=mockSend.mock.calls[0][0].request_id
  expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!)).toEqual({request_id:requestId,canvas_id:mockId,base_version:2})
  view.unmount();render(<Harness/>);expect(button('Generate canvas')).toBeDisabled();expect(mockSend).toHaveBeenCalledTimes(1)
  fireEvent.click(button('Check run status'));await screen.findByRole('button',{name:'Open result · v3'});expect(mockSend.mock.calls[1][0]).toEqual({
    site_id:site,instance_id:instance,instance_node_id:nodeId,request_id:requestId,original:{request_id:requestId,canvas_id:mockId,base_version:2}});expect(sessionStorage.length).toBe(0)
  expect(node.result).toEqual({canvas:{canvas_id:mockId,version:3}});fireEvent.click(button('Open result · v3'));await screen.findByText('Pinned v3')
  mockGet.mockResolvedValueOnce({id:mockId,head_version:4,permissions:{edit:true},archived_at:null});fireEvent.click(button('Edit latest'));await screen.findByText('compact');expect(node.result.canvas.version).toBe(3)
})
test('stale chips cannot widen into document context or cross cards; duplicating strips binding and Canvas tools; no publish input',()=>{
  const store=new CanvasCardSession(actor,site,instance), hint=store.captureClosed(withTarget);store.chips.set(nodeId,{label:'Headline',hint:{...hint,selection:[{kind:'layer',id:'title'}]}})
  expect(()=>store.captureClosed({...withTarget,settings:{canvas_target:{canvas_id:mockId,base_version:3}}})).toThrow(/selection/)
  expect(store.captureClosed({...withTarget,id:id(7)}).selection).toEqual([]);expect(()=>store.captureClosed({...withTarget,type:'generate-image'})).toThrow()
  const settings={...withTarget.settings,ui_position:{x:2,y:3},tool_overrides:{write_on_canvas:{},other:{}}}
  expect(imprentaSettingsForClonedType('generate-canvas',settings)).toEqual({ui_position:settings.ui_position,media_type:'canvas',tool_overrides:{other:{}}})
  expect(isValidPublishContentOrContextSource(withTarget,[])).toBe(false)
})
