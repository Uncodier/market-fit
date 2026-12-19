import { act, fireEvent, render, screen } from '@testing-library/react'
import { TextEncoder } from 'node:util'
import { prepareEditorHint } from '@/app/robots/canvas-chat-context'
import { requestsSpeech, useTranscriptionConfirmation } from '@/app/components/screen-assistant/use-transcription-confirmation'
import { validCanvasAskHint } from '@/lib/canvas/screen-context'
import type { CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'

const id='40000000-0000-4000-8000-000000000004'
const video={layer:'take',name:'Sample',duration:54000}
const selection={hint:{schema_version:1,screen_key:'canvases',resource:{kind:'canvas',id,version:13},selection:[],view:{mode:'design'}},video,readOnly:false}
const editor={getSelection:()=>selection,flushSelection:async()=>selection} as unknown as CanvasEditorHandle
beforeAll(()=>Object.assign(globalThis,{TextEncoder}))

test('the Spanish request prompts for approval; ordinary edits never supply speech approval',async()=>{
  expect(requestsSpeech('transcribe el video, y ponle captions al canvas porfa, ponle un buen estilo')).toBe(true)
  expect(requestsSpeech('Change the title')).toBe(false)
  expect(requestsSpeech('Necesito una transcripción')).toBe(true)
  const approve=jest.fn(async()=> 'bold' as const)
  expect(await prepareEditorHint(editor,id)).not.toHaveProperty('speech')
  expect(await prepareEditorHint(editor,id,13,false,approve)).not.toHaveProperty('speech')
  expect(approve).not.toHaveBeenCalled()
  expect(await prepareEditorHint(editor,id,undefined,false,async()=> 'ask')).not.toHaveProperty('speech')
  const hint=await prepareEditorHint(editor,id,undefined,false,approve)
  expect(hint.speech).toEqual({mode:'bold',layer:'take'})
  expect(validCanvasAskHint(hint)).toBe(true)
  expect(validCanvasAskHint({...hint,read_only:true})).toBe(false)
  expect(validCanvasAskHint({...hint,speech:{...hint.speech,price:0}})).toBe(false)
})

test('the confirmation shows the upper bound and only resolves after an explicit choice',async()=>{
  const complete=jest.fn(),cancel=jest.fn()
  function Offer(){
    const {dialog,confirm}=useTranscriptionConfirmation('editor',true)
    return <><button onClick={()=>{void confirm(video).then(complete,cancel)}}>Send</button>{dialog}</>
  }
  render(<Offer/>)
  fireEvent.click(screen.getByText('Send'))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('0.2 credits')
  await act(async()=>{fireEvent.click(screen.getByText('Cancel'))})
  expect(cancel).toHaveBeenCalledTimes(1);expect(complete).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Send'))
  await act(async()=>{fireEvent.click(screen.getByText('Bold captions'))})
  expect(complete).toHaveBeenCalledWith('bold')
})

test('unavailable media explains the restriction without a paid action',async()=>{
  const complete=jest.fn()
  function Offer(){
    const {dialog,confirm}=useTranscriptionConfirmation('editor',false)
    return <><button onClick={()=>{void confirm(video).then(complete)}}>Send</button>{dialog}</>
  }
  render(<Offer/>)
  fireEvent.click(screen.getByText('Send'))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('No audio will be sent')
  expect(screen.queryByText('Bold captions')).toBeNull()
  await act(async()=>{fireEvent.click(screen.getByText('Ask only'))})
  expect(complete).toHaveBeenCalledWith('ask')
})