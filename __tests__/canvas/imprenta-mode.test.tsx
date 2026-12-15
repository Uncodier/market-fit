import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ImprentaCardEditor } from '@/app/components/agents/imprenta-panel/card-editor'
import type { ImprentaNodeCardProps } from '@/app/components/agents/imprenta-panel/card-types'

let mockEnabled=true
jest.mock('@/app/canvas/use-canvas-features',()=>({useCanvasFeatures:()=>({editor:mockEnabled})}))
jest.mock('@/app/components/simple-messages-view/components/MediaParametersToolbar',()=>({MediaParametersToolbar:()=>null}))
const update=jest.fn(), setNodes=jest.fn(), save=jest.fn(), wait=jest.fn()
const canvas='abba0000-0000-4000-8000-000000000001'
const node={id:'card',instance_id:'instance',site_id:'site',type:'generate-canvas',status:'pending',settings:{canvas_target:{canvas_id:canvas,base_version:2},
  ui_position:{x:0,y:3},tool_overrides:{write_on_canvas:{target:canvas},read_canvas:{},other:{}}},result:{},prompt:{text:'Keep my prompt'}}
let guards:Record<string,unknown>
const props={node,currentSite:null,hasResult:false,hasRealChildren:false,isGenerating:false,textParams:{},imageParams:{},videoParams:{},audioParams:{},
  supabase:{from:()=>({update})},actions:{isImprentaWorkflowActionNode:()=>true,setNodes,trackNodeSave:save,waitForCanvasNode:wait}} as unknown as ImprentaNodeCardProps
beforeEach(()=>{jest.clearAllMocks();mockEnabled=true;guards={};save.mockImplementation((_id,p)=>p);wait.mockResolvedValue(node)
  update.mockImplementation(()=>{const q={eq:(k:string,v:unknown)=>{guards[k]=v;return q},select:()=>q,maybeSingle:async()=>({data:{id:'card'},error:null})};return q})})
test('mode is gated, locked by children/running/completion, and never offered on a result',()=>{
  const v=render(<ImprentaCardEditor {...props}/>);expect(screen.getByRole('button',{name:'Canvas'})).toBeEnabled()
  for(const change of [{hasRealChildren:true},{isGenerating:true},{node:{...props.node,status:'completed' as const}}]) {
    v.rerender(<ImprentaCardEditor {...props} {...change}/>);const button=screen.getByRole('button',{name:'Image'});expect(button).toBeDisabled();fireEvent.click(button)
  }
  mockEnabled=false;v.rerender(<ImprentaCardEditor {...props}/>);expect(screen.queryByRole('button',{name:'Canvas'})).toBeNull()
  mockEnabled=true;v.rerender(<ImprentaCardEditor {...props} hasResult/>);expect(screen.queryByRole('button',{name:'Canvas'})).toBeNull();expect(update).not.toHaveBeenCalled()
})
test('switching away after save removes the write target and overrides using the acknowledged settings',async()=>{
  const fresh={...node,settings:{...node.settings,canvas_target:{canvas_id:canvas,base_version:3}}};wait.mockResolvedValueOnce(fresh)
  render(<ImprentaCardEditor {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Image'}));await waitFor(()=>expect(setNodes).toHaveBeenCalled())
  expect(update).toHaveBeenCalledWith({type:'generate-image',settings:{ui_position:node.settings.ui_position,media_type:'image',tool_overrides:{other:{}}}})
  expect(guards).toMatchObject({settings:JSON.stringify(fresh.settings),result:'{}',status:'pending',type:'generate-canvas'})
})