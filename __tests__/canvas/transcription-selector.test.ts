import { TextEncoder } from 'node:util'
import { prepareEditorHint } from '@/app/robots/canvas-chat-context'
import { validCanvasAskHint } from '@/lib/canvas/screen-context'
import type { CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'

const id='40000000-0000-4000-8000-000000000004'
const video={layer:'take',name:'Sample',duration:54000}
const selection={hint:{schema_version:1,screen_key:'canvases',resource:{kind:'canvas',id,version:13},selection:[],view:{mode:'design'}},video,readOnly:false}
const editor={getSelection:()=>selection,flushSelection:async()=>selection} as unknown as CanvasEditorHandle
beforeAll(()=>Object.assign(globalThis,{TextEncoder}))

test('the editor forwards only a bounded layer selector, never a transcription command or price',async()=>{
  expect(await prepareEditorHint(editor,id)).not.toHaveProperty('video_layer')
  expect(await prepareEditorHint(editor,id,13,false,true)).not.toHaveProperty('video_layer')
  const omitted=await prepareEditorHint(editor,id,undefined,true,true)
  expect(omitted).not.toHaveProperty('video_layer')
  expect(omitted.omit_selection).toBe(true)
  expect(validCanvasAskHint(omitted)).toBe(true)
  expect(validCanvasAskHint({...omitted,video_layer:'take'})).toBe(false)
  const hint=await prepareEditorHint(editor,id,undefined,false,true)
  expect(hint).toEqual({canvas_id:id,version:13,read_only:false,selection:[],video_layer:'take'})
  expect(validCanvasAskHint(hint)).toBe(true)
  expect(validCanvasAskHint({...hint,read_only:true})).toBe(false)
  expect(validCanvasAskHint({...hint,video_layer:'https://example.invalid'})).toBe(false)
  expect(validCanvasAskHint({...hint,speech:{layer:'take',mode:'bold'}})).toBe(false)
  expect(validCanvasAskHint({...hint,price:0})).toBe(false)
})

test('interactive captions do not require background media or authorize it',()=>{
  const scope=(flags:object)=>parseWorkspaceScreenScope({actor_id:'actor',site_id:'site',role:'owner',blocked_screens:[],
    location_restricted:false,canvas_features:{editor:true,assistant:true,media:false,...flags}},'actor','site')
  expect(scope({transcription:true})).toMatchObject({canvas:{media:false,transcription:true}})
  expect(scope({media:true,transcription:false})).toMatchObject({canvas:{transcription:false}})
  expect(scope({assistant:false,transcription:true})).toMatchObject({canvas:{transcription:false}})
  expect(scope({})).toMatchObject({canvas:{transcription:false}})
  expect(scope({media:true})).toMatchObject({canvas:{transcription:true}})
})