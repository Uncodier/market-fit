import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { Headers, Response } from 'cross-fetch'
import { TextEncoder } from 'node:util'
import { CanvasEditor, type CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { createCanvasStarter, parseCanvasDocument } from '@/lib/canvas/document'
import type { CanvasSnapshot, CanvasReceipt, CanvasCommand } from '@/lib/canvas/contracts'
import { CanvasApiError } from '@/lib/canvas/transport'
import { EditorPageShell } from './editor-page-shell'

const id='77e262cf-a708-43ae-80b5-8d0f44b32246'
jest.unmock('next/image')
let mockActor='actor',head:CanvasSnapshot
const mockApi={getCanvas:jest.fn(),commandCanvas:jest.fn(),getCanvasOperation:jest.fn(),listCanvasVersions:jest.fn(),newCanvasOperationId:jest.fn()}
jest.mock('@/app/components/canvas/CanvasFrame',()=>({CanvasFrame:()=> <div data-testid="frame"/>}))
jest.mock('@/app/context/WorkspaceAccessSnapshot',()=>({useWorkspaceAccessSnapshot:()=>({actor:mockActor,siteId:'site'})}))
jest.mock('@/app/canvas/use-canvas-features',()=>({useCanvasFeatures:()=>({editor:true,media:false})}))
jest.mock('@/lib/canvas/transport/use-canvas-transport',()=>({useCanvasTransport:()=>mockApi}))
const mockCapture = jest.fn()
jest.mock('@/app/teleprompter/use-recording',()=>({useRecording: (mode: string, _title: string, _content: string, _site: unknown, _started: unknown, capture: { onCaptured: (file: File, duration: number) => void })=>({
  startRecording: () => mockCapture(mode, capture.onCaptured),
})}))

beforeAll(()=>{Object.assign(globalThis,{TextEncoder});if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>id})})
beforeEach(()=>{
  mockActor='actor';sessionStorage.clear();Object.values(mockApi).forEach(fn=>fn.mockReset())
  const html=createCanvasStarter({title:'Launch'});head={id,title:'Launch',html,bytes:html.length,sha256:'0'.repeat(64),version:4,head_version:4,runtime_version:'1',width:1920,height:1080,duration_ms:5000,archived_at:null,permissions:{edit:true,restore:false,create:true,delete:false}}
  mockApi.getCanvas.mockImplementation(async(_id:string,v?:number)=>v?{...head,version:v,permissions:{...head.permissions,edit:false,restore:true}}:head)
  mockApi.newCanvasOperationId.mockReturnValue(id)
  mockApi.listCanvasVersions.mockResolvedValue({items:[],next_cursor:null})
  mockApi.commandCanvas.mockImplementation(async(_id:string,cmd:CanvasCommand)=>{
    if(cmd.action!=='replace'||cmd.expected_version!==head.version)throw new Error('Unexpected command')
    head={...head,version:head.version+1,head_version:head.version+1,html:cmd.html}
    return {saved:true,changed:true,canvas_id:id,version:head.version,editor_path:`/canvas/${id}?version=${head.version}`}
  })
})
const chooseHeadline=async()=>fireEvent.click(await screen.findByRole('radio',{name:'Headline'}))

test.each([['audio','audio'],['video','video-audio']] as const)('records %s with the teleprompter and inserts only after the asset upload is confirmed', async(kind,mode)=>{
  const assetId='aa000001-0000-4000-8000-000000000013'
  const file=new File(['recording'],`Take.webm`,{type:`${kind}/webm`})
  const originalFetch=global.fetch, originalURL=URL.createObjectURL, originalRevoke=URL.revokeObjectURL
  URL.createObjectURL=jest.fn(()=> 'blob:recording'); URL.revokeObjectURL=jest.fn()
  let attempts=0
  const upload=jest.fn(async(_url: RequestInfo | URL, options?: RequestInit)=>{
    if(options?.method!=='POST')return new Response(JSON.stringify({items:[],next:null,can_upload:true}))
    if(!attempts++)return new Response(null,{status:503})
    return new Response(JSON.stringify({id:new Headers(options.headers).get('Idempotency-Key'),name:file.name,mime:file.type,kind,
      ...(kind==='video'&&{workspaceVideoDigest:'b'.repeat(64),videoSize:{width:720,height:1280}})}))
  })
  global.fetch=upload
  mockCapture.mockImplementationOnce((_,captured)=>captured(file,800))
  const view=render(<CanvasEditor canvasId={assetId} surface="page" detail="full"/>)
  try {
    fireEvent.mouseDown(await screen.findByRole('tab',{name:'Insert'}),{button:0})
    fireEvent.change(await screen.findByLabelText('Playhead (ms)'),{target:{value:1200}})
    fireEvent.click(screen.getByRole('button',{name:`New ${kind}`}))
    const teleprompter=within(await screen.findByRole('region',{name:`Teleprompter · New ${kind}`}))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab',{name:'Insert'})).not.toBeInTheDocument()
    fireEvent.change(teleprompter.getByLabelText('Teleprompter script'),{target:{value:'Read the script'}})
    expect(teleprompter.getByRole('region',{name:'Script'})).toHaveTextContent('Read the script')
    fireEvent.click(teleprompter.getByRole('button',{name:'Start recording'}))
    expect(mockCapture).toHaveBeenCalledWith(mode,expect.any(Function))
    const save=await teleprompter.findByRole('button',{name:'Save and insert'})
    fireEvent.click(save)
    expect(await teleprompter.findByRole('alert')).toHaveTextContent('Could not confirm the upload')
    expect(mockApi.commandCanvas).not.toHaveBeenCalled()
    fireEvent.click(teleprompter.getByRole('button',{name:'Save and insert'}))
    await waitFor(()=>expect(screen.queryByRole('region',{name:`Teleprompter · New ${kind}`})).not.toBeInTheDocument())
    await screen.findByRole('button',{name:'Clip: Take.webm'})
    const requests=upload.mock.calls.filter(([,options])=>options?.method==='POST')
    expect(requests).toHaveLength(2)
    expect(requests[0][1]?.headers).toMatchObject({'X-Canvas-Expected-Site':'site','X-Canvas-Expected-Actor':'actor'})
    const keys=requests.map(([,options])=>new Headers(options?.headers).get('Idempotency-Key'))
    expect(keys[0]).toBeTruthy();expect(keys[1]).toBe(keys[0])
    await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save now'})))
    const attrs=kind==='audio'?{'data-asset-id':keys[0]}:{'data-workspace-video':`${keys[0]}:${'b'.repeat(64)}`}
    expect(parseCanvasDocument(head.html).layers.at(-1)).toMatchObject({kind,inMs:1200,outMs:2000,attrs,
      ...(kind==='video'&&{w:607.5,h:1080,x:656.25,y:0})})
    if(kind==='video')expect(head.html).not.toContain('data-asset-id')
  } finally { view.unmount();global.fetch=originalFetch; URL.createObjectURL=originalURL; URL.revokeObjectURL=originalRevoke }
})
test('live Assets uses the scoped private library and inserts an asset reference, not demo artwork',async()=>{
  const asset={id:'bad39bbb-7d0f-400a-b75a-30544a8671c9',name:'Brand mark',kind:'image',mime:'image/png',insertable:true,preview:null}
  jest.mocked(fetch).mockResolvedValueOnce({ok:true,json:async()=>({items:[asset],next:null,can_upload:true})} as Response)
  const ref=createRef<CanvasEditorHandle>()
  render(<CanvasEditor canvasId={id} surface="page" detail="full" ref={ref}/> )
  fireEvent.mouseDown(await screen.findByRole('tab',{name:'Assets'}),{button:0})
  fireEvent.click(await screen.findByRole('button',{name:/Brand mark/}))
  expect(fetch).toHaveBeenCalledWith('/api/canvases/library-assets?query=',expect.objectContaining({credentials:'same-origin',headers:{'X-Canvas-Expected-Actor':mockActor,'X-Canvas-Expected-Site':'site'}}))
  expect(screen.getByRole('button',{name:'Add asset'})).toBeEnabled()
  expect(screen.queryByRole('button',{name:'Studio spark'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Insert at playhead'}))
  await act(async()=>{await ref.current!.flush()})
  expect(parseCanvasDocument(head.html).layers.find(l=>l.name===asset.name)).toMatchObject({kind:'image',attrs:{'data-asset-id':asset.id}})
})
test('Import and insert saves a video layer at the playhead using the private ID, not the public original or poster',async()=>{
  const video={id:'ca000001-0000-4000-8000-000000000003',name:'gemini_video_1.mp4',mime:'video/mp4',kind:'video',insertable:false,importable:true,
    preview:{type:'image',url:'https://db.makinari.com/storage/v1/object/public/assets/clip-poster.png'}}
  let copyId=''
  const list={ok:true,json:async()=>({items:[video],next:null,can_upload:true})} as Response
  jest.mocked(fetch).mockResolvedValueOnce(list).mockImplementationOnce(async (_url,req)=>{
    copyId=new Headers(req?.headers).get('Idempotency-Key')!
    return {status:201,json:async()=>({id:copyId,sourceId:video.id,operationId:copyId,name:video.name,mime:video.mime,kind:'video',workspaceVideoDigest:'e'.repeat(64),videoSize:{width:192,height:320}})} as Response
  }).mockResolvedValueOnce(list)
  const ref=createRef<CanvasEditorHandle>()
  render(<CanvasEditor ref={ref} canvasId={id} surface="page" detail="full"/>)
  fireEvent.change(await screen.findByLabelText('Playhead (ms)'),{target:{value:1200}})
  fireEvent.click(await screen.findByRole('button',{name:video.name}))
  fireEvent.click(screen.getByRole('button',{name:'Import and insert'}))
  await screen.findByRole('button',{name:`Clip: ${video.name}`})
  await act(async()=>{await ref.current!.flush()})
  expect(copyId).not.toBe('');expect(copyId).not.toBe(video.id)
  expect(parseCanvasDocument(head.html).layers.at(-1)).toMatchObject({kind:'video',inMs:1200,x:864,y:380,w:192,h:320,attrs:{'data-workspace-video':`${copyId}:${'e'.repeat(64)}`}})
  expect(head.html).not.toContain('data-asset-id')
  expect(head.html).not.toContain(video.id);expect(head.html).not.toContain(video.preview.url)
})

test.each(['insert','scope change','no access','draft change'])('saved library clip reads size only on a new insertion (%s)',async mode=>{
  const digest='c'.repeat(64), clip={id:'aa000001-0000-4000-8000-000000000013',kind:'video',mime:'video/mp4',name:'Camera clip',
    insertable:true,preview:null,workspaceVideoDigest:digest}
  if(!AbortSignal.any)Object.defineProperty(AbortSignal,'any',{value:(signals:AbortSignal[])=>signals[0]})
  if(!AbortSignal.timeout)Object.defineProperty(AbortSignal,'timeout',{value:()=>new AbortController().signal})
  const page={ok:true,json:async()=>({items:[clip],next:null,can_upload:false})} as Response
  const done=Promise.withResolvers<Response>(), list=jest.mocked(fetch).mockReset()
  list.mockResolvedValueOnce(page).mockReturnValueOnce(done.promise).mockResolvedValue(page)
  const ref=createRef<CanvasEditorHandle>(), editor=<CanvasEditor canvasId={id} surface="page" detail="full" ref={ref}/>
  const view=render(editor)
  fireEvent.click(await screen.findByRole('button',{name:clip.name}))
  const url=`/api/canvases/library-assets/${clip.id}/video-size?digest=${digest}`
  expect(list.mock.calls.filter(([endpoint])=>endpoint===url)).toHaveLength(0)
  fireEvent.change(await screen.findByLabelText('Playhead (ms)'),{target:{value:800}})
  const add=screen.getByRole('button',{name:'Insert at playhead'})
  fireEvent.click(add); fireEvent.click(add)
  const reads=list.mock.calls.filter(([endpoint])=>endpoint===url)
  expect(reads).toHaveLength(1); expect(reads[0][1]).toMatchObject({credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',
    headers:{'X-Canvas-Expected-Actor':mockActor,'X-Canvas-Expected-Site':'site'}})
  expect(screen.queryByRole('button',{name:`Clip: ${clip.name}`})).toBeNull()
  fireEvent.change(screen.getByLabelText('Playhead (ms)'),{target:{value:1700}})
  if(mode==='scope change'){mockActor='different';view.rerender(<CanvasEditor canvasId={id} surface="page" detail="full" ref={ref}/>)}
  if(mode==='draft change'){
    fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
    fireEvent.change(await screen.findByLabelText('HTML source'),{target:{value:head.html+'<!-- another change -->'}})
  }
  await act(async()=>{done.resolve({ok:mode!=='no access',json:async()=>({videoSize:{width:48,height:80}})} as Response)})
  if(mode==='insert'){
    await screen.findByRole('button',{name:`Clip: ${clip.name}`})
    await act(async()=>{await ref.current!.flush()})
    const videos=parseCanvasDocument(head.html).layers.filter(l=>l.kind==='video')
    expect(videos).toHaveLength(1);expect(videos[0]).toMatchObject({x:936,y:500,w:48,h:80,inMs:800,attrs:{'data-workspace-video':`${clip.id}:${digest}`}})
  }else{
    expect(mockApi.commandCanvas).not.toHaveBeenCalled();expect(screen.queryByRole('button',{name:`Clip: ${clip.name}`})).toBeNull()
    if(mode==='scope change')expect(reads[0][1]?.signal?.aborted).toBe(true)
    else expect(await screen.findByRole('alert')).toHaveTextContent(mode==='draft change'?'The draft changed':'Could not insert this video')
  }
})

test.each(['stale base','archived'])('an embedded card never mounts editable content for a %s',async(reason)=>{
  if(reason==='archived')head={...head,archived_at:'2026-12-01T00:00:00Z'}
  const ref=createRef<CanvasEditorHandle>()
  render(<CanvasEditor ref={ref} canvasId={id} initialHeadVersion={reason==='stale base'?3:4} surface="embedded" detail="compact"/>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Re-select');expect(ref.current).toBeNull()
  expect(screen.queryByLabelText('Selected layer')).toBeNull();expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})
test('compact → full → compact keeps the draft, undo, playhead and target; frozen Run cannot retarget',async()=>{
  const ref=createRef<CanvasEditorHandle>(),saved=jest.fn(),parentPointer=jest.fn()
  const close=jest.fn()
  const view=(detail:'compact'|'full')=><EditorPageShell canvasId={id}><div onPointerDown={parentPointer}><CanvasEditor canvasId={id} detail={detail} surface="embedded" ref={ref} onSaved={saved} onClose={detail==='full'?close:undefined}/></div></EditorPageShell>
  const mounted=render(view('compact'));await chooseHeadline()
  const t=screen.getByLabelText('Title text');fireEvent.pointerDown(t);expect(parentPointer).not.toHaveBeenCalled()
  fireEvent.change(t,{target:{value:'Approved title'}});fireEvent.blur(t);expect(ref.current!.isDirty()).toBe(true)
  mounted.rerender(view('full'))
  const timeline=within(await screen.findByRole('region',{name:'Timeline'}))
  const editor=within(screen.getByRole('region',{name:'Canvas editor'}))
  expect(editor.getByRole('heading',{name:'Launch'})).toBeVisible()
  expect(editor.getByRole('button',{name:'Done'})).toBeVisible()
  const crumb=within(screen.getByRole('navigation',{name:'Breadcrumb'}))
  expect(crumb.queryByText('Launch')).not.toBeInTheDocument()
  const headline=timeline.getByRole('button',{name:'Headline',pressed:true})
  expect(screen.queryByLabelText('Selected layer')).not.toBeInTheDocument()
  fireEvent.change(await screen.findByLabelText('Playhead (ms)'),{target:{value:1250}});const frozen=ref.current!.getSelection()!
  const background=timeline.getByRole('button',{name:'Background',pressed:false});fireEvent.click(background)
  expect(background).toHaveAttribute('aria-pressed','true');expect(headline).toHaveAttribute('aria-pressed','false')
  let frozenV=0;await act(async()=>{const checked=await ref.current!.flushSelection(frozen);frozenV=checked.hint.resource.kind==='canvas'?checked.hint.resource.version:0
    expect(checked.hint.selection).toEqual([{kind:'layer',id:'headline'}]);expect(checked.hint.view.playhead_ms).toBe(1250);expect(checked.hint.screen_key).toBe('contentCreator')})
  expect(frozenV).toBe(5);expect(saved).toHaveBeenCalledTimes(1);expect(mockApi.commandCanvas).toHaveBeenCalledTimes(1)
  expect(editor.getAllByRole('status').map(node=>node.textContent)).toContain('Saved v5')
  expect(crumb.queryByRole('status')).not.toBeInTheDocument()
  fireEvent.click(editor.getByRole('button',{name:'Done'}));expect(close).toHaveBeenCalledTimes(1)
  expect(parseCanvasDocument(head.html).layers.find(l=>l.id==='headline')?.text).toBe('Approved title')
  mounted.rerender(view('compact'));expect(await screen.findByRole('radio',{name:'Background',checked:true})).toBeVisible()
  await chooseHeadline();expect(screen.getByLabelText('Title text')).toHaveValue('Approved title')
  fireEvent.click(screen.getByRole('button',{name:'Undo edit'}));expect(screen.getByLabelText('Title text')).toHaveValue('Launch')
  fireEvent.click(screen.getByRole('button',{name:'Redo edit'}));expect(screen.getByLabelText('Title text')).toHaveValue('Approved title')
})
test('pinned views disable quick edits; actor switch removes old source while loading',async()=>{
  const ref=createRef<CanvasEditorHandle>(),view=()=> <CanvasEditor canvasId={id} version={2} surface="page" detail="compact" ref={ref}/>
  const mounted=render(view());await chooseHeadline();expect(screen.getByLabelText('Title text')).toBeDisabled()
  expect(ref.current!.getSelection()).toMatchObject({readOnly:true,hint:{resource:{id,version:2}}})
  expect(screen.queryByRole('button',{name:'Save now'})).not.toBeInTheDocument();await act(async()=>{expect((await ref.current!.flush()).version).toBe(2)})
  mockActor='someone-else';mockApi.getCanvas.mockImplementation(()=>new Promise(()=>{}));mounted.rerender(view());expect(screen.queryByText('Launch')).not.toBeInTheDocument();expect(ref.current).toBeNull()
})

test.each(['viewer','archived'])('%s page labels its breadcrumb and projects read-only context or withholds the resource entirely',async mode=>{
  head={...head,permissions:{...head.permissions,edit:false},archived_at:mode==='archived'?'2026-12-01T00:00:00Z':null}
  const ref=createRef<CanvasEditorHandle>(),publish=jest.fn()
  render(<EditorPageShell canvasId={id}><CanvasEditor canvasId={id} surface="page" detail="full" ref={ref} onSelectionChange={publish}/></EditorPageShell>); await screen.findByRole('region',{name:'Canvas editor'})
  const topbar=within(screen.getByRole('navigation',{name:'Breadcrumb'}))
  expect(await topbar.findByText(mode==='archived'?'Archived':'Read-only')).toBeVisible()
  expect(topbar.getByRole('status')).toHaveTextContent('Saved v4')
  expect(screen.queryByRole('button',{name:'Edit latest'})).not.toBeInTheDocument()
  const projection=ref.current!.getSelection()
  if(mode==='archived')expect(projection).toBeNull()
  else {expect(projection).toMatchObject({readOnly:true,hint:{resource:{id,version:4}}});expect(projection!.hint).not.toHaveProperty('readOnly')}
  expect(publish).toHaveBeenLastCalledWith(projection);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})
test('flush commits a focused field, one undo step, and stale external receipts never replace the draft',async()=>{
  const ref=createRef<CanvasEditorHandle>();render(<CanvasEditor canvasId={id} surface="embedded" detail="compact" ref={ref}/>)
  await chooseHeadline();fireEvent.change(screen.getByLabelText('Width (px)'),{target:{value:'500'}})
  await act(async()=>{await ref.current!.flush()});expect(parseCanvasDocument(head.html).layers.find(l=>l.id==='headline')?.w).toBe(500)
  fireEvent.change(screen.getByLabelText('Title text'),{target:{value:'Retain me'}});fireEvent.blur(screen.getByLabelText('Title text'))
  const remote:CanvasReceipt={saved:true,changed:true,canvas_id:id,version:7,editor_path:`/canvas/${id}?version=7`};act(()=>ref.current!.receiveReceipt(remote))
  expect(screen.getByText('Conflict')).toBeInTheDocument();await expect(ref.current!.flush()).rejects.toThrow();expect(screen.getByLabelText('Title text')).toHaveValue('Retain me')
  expect(mockApi.commandCanvas).toHaveBeenCalledTimes(1)
})
test('a newer Robots receipt cannot reload a page editor over a pending source field', async () => {
  const ref = createRef<CanvasEditorHandle>()
  render(<CanvasEditor canvasId={id} surface="page" detail="full" ref={ref} />)
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Source' }), { button: 0 })
  const field = await screen.findByLabelText('HTML source'), draft = head.html + '<!-- local edits after Ask -->'
  fireEvent.change(field, { target: { value: draft } })
  const remote: CanvasReceipt = { saved: true, changed: true, canvas_id: id, version: 5, editor_path: `/canvas/${id}?version=5` }
  act(() => ref.current!.receiveReceipt(remote))
  expect(ref.current!.isDirty()).toBe(true); expect(field).toHaveValue(draft)
  expect(mockApi.getCanvas).toHaveBeenCalledTimes(1); expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})

test('Space controls the page timeline even on a pinned revision, without taking over text or other controls', async () => {
  const view = render(<CanvasEditor canvasId={id} version={2} surface="page" detail="full" />)
  const list = await screen.findByRole('region', { name: 'Track list' })
  const playhead = screen.getByLabelText('Playhead (ms)')
  const press = (target: HTMLElement, options: KeyboardEventInit = {}) => fireEvent.keyDown(target, { key: ' ', ...options })
  expect(screen.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-keyshortcuts', 'Space')
  expect(press(document.body)).toBe(false)
  expect(press(list, { repeat: true })).toBe(false)
  expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible()
  expect(press(list)).toBe(false)
  fireEvent.change(playhead, { target: { value: '1250' } })
  expect(press(playhead)).toBe(false)
  expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
  for (const options of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
    expect(press(list, options)).toBe(true)
  }
  expect(press(screen.getByLabelText('Loop'))).toBe(true)
  expect(press(screen.getByRole('button', { name: 'Step forward one frame' }))).toBe(true)
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Source' }), { button: 0 })
  expect(press(await screen.findByLabelText('HTML source'))).toBe(true)
  expect(screen.getByRole('button', { name: 'Play' })).toBeVisible()
  expect(mockApi.commandCanvas).not.toHaveBeenCalled()
  view.unmount()
  expect(press(document.body)).toBe(true)
})

test('the embedded editor does not claim the page playback shortcut', async () => {
  render(<CanvasEditor canvasId={id} surface="embedded" detail="full" />)
  const play = await screen.findByRole('button', { name: 'Play' })
  expect(play).not.toHaveAttribute('aria-keyshortcuts')
  expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(true)
  expect(play).toHaveAccessibleName('Play')
})

test('source and clip edits preserve neighboring bytes and play controls never post revisions',async()=>{
  const ref=createRef<CanvasEditorHandle>();render(<EditorPageShell canvasId={id}><CanvasEditor canvasId={id} surface="page" detail="full" ref={ref}/></EditorPageShell>)
  await screen.findByRole('region',{name:'Canvas editor'});fireEvent.click(screen.getByRole('button',{name:'Step forward one frame'}));fireEvent.click(screen.getByRole('button',{name:'Step back one frame'}))
  expect(ref.current!.isDirty()).toBe(false);expect(mockApi.commandCanvas).not.toHaveBeenCalled()
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0});const source=await screen.findByLabelText('HTML source');const next=head.html.replace('</body>','<!--keep &alpha; unchanged--></body>')
  fireEvent.change(source,{target:{value:next}});fireEvent.blur(source);fireEvent.mouseDown(screen.getByRole('tab',{name:'Design'}),{button:0})
  const timeline=within(await screen.findByRole('region',{name:'Timeline'}))
  fireEvent.click(timeline.getByRole('button',{name:'Headline',pressed:false}))
  const actions=within(timeline.getByRole('group',{name:'Actions for Headline'}))
  fireEvent.click(actions.getByRole('button',{name:'Inspect layer'}));const field=screen.getByLabelText('Clip start (ms)');fireEvent.change(field,{target:{value:'700'}});fireEvent.blur(field)
  await act(async()=>{await ref.current!.flush()});expect(head.html).toContain('<!--keep &alpha; unchanged-->');expect(parseCanvasDocument(head.html).layers.find(l=>l.id==='headline')?.inMs).toBe(700)
  await waitFor(()=>expect(within(screen.getByRole('navigation',{name:'Breadcrumb'})).getByRole('status')).toHaveTextContent('Saved v5'))
})

test('the topbar retires protected title, revision status and actions when the editor identity changes',async()=>{
  const view=()=> <EditorPageShell canvasId={id} version="2"><CanvasEditor canvasId={id} version={2} surface="page" detail="full"/></EditorPageShell>
  const mounted=render(view()),topbar=within(screen.getByRole('navigation',{name:'Breadcrumb'}))
  expect(await topbar.findByText('Launch')).toBeVisible()
  expect(topbar.getByRole('status')).toHaveTextContent('Saved v2')
  const editor=within(screen.getByRole('region',{name:'Canvas editor'}))
  expect(topbar.getByText('Immutable revision')).toBeVisible();expect(editor.getByRole('button',{name:'Edit latest'})).toBeVisible()
  mockActor='someone-else';mockApi.getCanvas.mockImplementation(()=>new Promise(()=>{}));mounted.rerender(view())
  expect(topbar.getByRole('link',{name:'Canvas'})).toHaveAttribute('href','/canvas')
  expect(topbar.queryByText('Launch')).not.toBeInTheDocument();expect(topbar.queryByText('Saved v2')).not.toBeInTheDocument()
  expect(topbar.queryByText('Immutable revision')).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Edit latest'})).not.toBeInTheDocument()
})

test('access loss during a save removes the protected breadcrumb while leaving the library link',async()=>{
  render(<EditorPageShell canvasId={id}><CanvasEditor canvasId={id} surface="page" detail="full"/></EditorPageShell>)
  const topbar=within(screen.getByRole('navigation',{name:'Breadcrumb'}))
  expect(await topbar.findByText('Launch')).toBeVisible();expect(topbar.getByRole('status')).toHaveTextContent('Saved v4')
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Source'}),{button:0})
  fireEvent.change(await screen.findByLabelText('HTML source'),{target:{value:head.html+'<!-- edited -->'}})
  expect(topbar.getByRole('status')).toHaveTextContent('Unsaved')
  mockApi.commandCanvas.mockRejectedValueOnce(new CanvasApiError('forbidden'))
  fireEvent.click(screen.getByRole('button',{name:'Save now'}))
  expect(await screen.findByRole('button',{name:'Check access'})).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('Canvas unavailable')
  expect(topbar.queryByText('Launch')).not.toBeInTheDocument();expect(topbar.queryByRole('status')).not.toBeInTheDocument()
  expect(topbar.getByRole('link',{name:'Canvas'})).toHaveAttribute('href','/canvas')
})

test('full editor keeps edit commands before its view list and layer actions on a single selected track', async () => {
  render(<CanvasEditor canvasId={id} surface="page" detail="full" />)
  const timeline = within(await screen.findByRole('region', { name: 'Timeline' }))
  const viewer = within(screen.getByRole('group', { name: 'Viewer controls' }))
  const ordered = [...['Undo edit', 'Redo edit', 'Save now'].map(name => viewer.getByRole('button', { name })),
    viewer.getByRole('tablist', { name: 'Editor view' })]
  for (const [index, element] of ordered.slice(1).entries()) {
    expect(ordered[index].compareDocumentPosition(element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  }
  expect(screen.queryByLabelText('Selected layer')).not.toBeInTheDocument()
  expect(timeline.queryByRole('group', { name: /^Actions for / })).not.toBeInTheDocument()
  const headline = timeline.getByRole('button', { name: 'Headline', pressed: false })
  const background = timeline.getByRole('button', { name: 'Background', pressed: false })
  fireEvent.click(headline)
  expect(headline).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByLabelText('Selected layer')).not.toBeInTheDocument()
  const actions = within(timeline.getByRole('group', { name: 'Actions for Headline' }))
  const inspect = actions.getByRole('button', { name: 'Inspect layer' }), lock = actions.getByRole('button', { name: 'Lock' })
  expect(inspect.compareDocumentPosition(lock)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  fireEvent.click(background, { shiftKey: true })
  expect(background).toHaveAttribute('aria-pressed', 'true'); expect(headline).toHaveAttribute('aria-pressed', 'true')
  expect(timeline.queryByRole('group', { name: /^Actions for / })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Inspect layer' })).not.toBeInTheDocument()
  fireEvent.click(background)
  expect(headline).toHaveAttribute('aria-pressed', 'false')
  expect(timeline.getByRole('group', { name: 'Actions for Background' })).toBeInTheDocument()
  expect(mockApi.commandCanvas).not.toHaveBeenCalled()
})