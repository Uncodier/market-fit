import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CanvasTimeline } from '@/app/components/canvas/editor/CanvasTimeline'
import { CanvasClock } from '@/app/components/canvas/editor/clock'
import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { loadFrameAssetPlans } from '@/lib/canvas/frame-assets'
import { readDemoLocalAsset } from '@/app/canvas/demo/recorded-media'
import { paintMediaFilmstrip } from '@/app/components/canvas/editor/media-filmstrip'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const siteId = uuid(1), canvasId = uuid(2), actorId = uuid(3)
let mockActor: string | undefined, mockDemoSite: string | undefined
jest.mock('@/app/context/WorkspaceAccessSnapshot',()=>({useWorkspaceAccessSnapshot:()=>({actor:mockActor,siteId})}))
jest.mock('@/app/components/canvas/editor/isolated-adapter',()=>({useIsolatedCanvasAdapter:()=>mockDemoSite ? {siteId:mockDemoSite} : null}))
jest.mock('@/app/canvas/demo/recorded-media',()=>({readDemoLocalAsset:jest.fn()}))
jest.mock('@/lib/canvas/frame-assets',()=>({ ...jest.requireActual('@/lib/canvas/frame-assets'), loadFrameAssetPlans:jest.fn() }))
jest.mock('@/app/components/canvas/editor/media-filmstrip',()=>({filmstripTileHeight:64,paintMediaFilmstrip:jest.fn()}))

const starter = parseCanvasDocument(createCanvasStarter({title:'Opening title'}))
const from = (doc: typeof starter, layer: Parameters<typeof insertCanvasLayer>[1]) => parseCanvasDocument(insertCanvasLayer(doc,layer))
const props = () => ({clock:new CanvasClock(),ids:[],editable:true,dragging:false,select:jest.fn(),patch:jest.fn(),report:jest.fn(),onShelfDrop:jest.fn(),onReorder:jest.fn()})
const clip = (name: string) => screen.getByRole('button',{name:`Clip: ${name}`}).parentElement!

const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL
const createUrl = jest.fn(()=> 'blob:timeline-art'), revokeUrl = jest.fn()
beforeEach(()=>{
  mockActor=actorId; mockDemoSite=undefined
  jest.mocked(loadFrameAssetPlans).mockReset(); jest.mocked(readDemoLocalAsset).mockReset()
  jest.mocked(paintMediaFilmstrip).mockReset().mockImplementation(async(...args)=>args[6]())
  createUrl.mockClear(); revokeUrl.mockClear()
  URL.createObjectURL=createUrl; URL.revokeObjectURL=revokeUrl
})
afterEach(()=>{URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke})

test('shows isolated artwork for shapes, HTML and text, and updates it from the draft',()=>{
  const shapes = from(starter,{id:'triangle',kind:'svg',name:'Triangle',html:'<svg viewBox="0 0 10 10"><polygon points="0,10 5,0 10,10" fill="red" onclick="never()"/><image href="https://example.invalid/a"/></svg>'})
  const doc = from(shapes,{id:'block',kind:'html',name:'Lower third',html:'<div style="color:blue"><b>Speaker</b><script>blocked()</script></div>'})
  const frame = (name: string) => screen.getByTitle<HTMLIFrameElement>(`${name} preview`)
  const handlers = props(), view = render(<CanvasTimeline {...handlers} doc={doc}/>)
  expect(frame('Triangle')).toHaveAttribute('sandbox','')
  expect(frame('Triangle').srcdoc).toContain('<polygon')
  expect(frame('Triangle').srcdoc).not.toMatch(/onclick|example\.invalid|<image/)
  expect(frame('Lower third').srcdoc).toContain('<b>Speaker</b>')
  expect(frame('Lower third').srcdoc).not.toContain('blocked()')
  expect(frame('Headline').srcdoc).toContain('Opening title')
  expect(frame('Background').srcdoc).toContain('background:#18302c')
  fireEvent.click(screen.getByRole('button',{name:'Clip: Triangle'}))
  expect(handlers.select).toHaveBeenCalledWith('triangle')
  view.rerender(<CanvasTimeline {...handlers} doc={parseCanvasDocument(editCanvasLayer(doc,'headline',{text:'Revised title'}))}/>)
  expect(frame('Headline').srcdoc).toContain('Revised title')
  expect(loadFrameAssetPlans).not.toHaveBeenCalled()
})

test('renders more tiles when a clip widens and samples the updated key poses after an edit',()=>{
  const width = jest.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(90)
  const observers: (() => void)[] = [], originalObserver = globalThis.ResizeObserver
  globalThis.ResizeObserver = class {
    constructor(cb: () => void) { observers.push(cb) }
    observe() {} disconnect() {}
  } as unknown as typeof ResizeObserver
  try {
    const shapes = from(starter,{id:'shape',name:'Shape',kind:'svg',html:'<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'})
    const doc = parseCanvasDocument(editCanvasLayer(shapes,'shape',{keys:[{t:2200,x:900,rotate:90,opacity:.5}]}))
    const view = render(<CanvasTimeline {...props()} doc={doc}/>)
    const frame = screen.getByTitle<HTMLIFrameElement>('Shape preview')
    expect(frame.srcdoc.match(/data-time-ms=/g)).toHaveLength(1)
    width.mockReturnValue(420)
    act(()=>observers.forEach(cb=>cb()))
    expect(frame.srcdoc.match(/data-time-ms=/g)).toHaveLength(5)
    expect(frame.srcdoc).toContain('data-time-ms="2200"')
    expect(frame.srcdoc).toContain('opacity:0.5;transform:rotate(90deg)')
    const edited = parseCanvasDocument(editCanvasLayer(doc,'shape',{keys:[{t:2200,x:900,rotate:60,opacity:.7}]}))
    view.rerender(<CanvasTimeline {...props()} doc={edited}/>)
    expect(frame.srcdoc).toContain('opacity:0.7;transform:rotate(60deg)')
  } finally {width.mockRestore();globalThis.ResizeObserver=originalObserver}
})

test('uses scoped visual pins only, reuses duplicate art and clears it on revision or identity changes',async()=>{
  const image = from(starter,{id:'photo',name:'Photo',kind:'image',assetId:uuid(4)})
  const copy = from(image,{id:'photo-copy',name:'Photo copy',kind:'image',assetId:uuid(4)})
  const video = from(copy,{id:'shot',name:'Shot',kind:'video',assetId:uuid(5)})
  const doc = from(video,{id:'sound',kind:'audio',assetId:uuid(6)})
  const handlers = props(), view = render(<CanvasTimeline {...handlers} doc={doc} canvasId={canvasId} version={4}/>)
  const load = jest.mocked(loadFrameAssetPlans)
  expect(load).toHaveBeenCalledTimes(1)
  const [plans, scope, signal, receive] = load.mock.calls[0]
  expect(scope).toEqual({actorId,siteId,canvasId,version:4})
  expect(plans.map(({id,kind})=>({id,kind}))).toEqual([{id:uuid(4),kind:'image'},{id:uuid(5),kind:'video'}])
  act(()=>{receive(plans[0],'image/png',new ArrayBuffer(1));receive(plans[1],'video/mp4',new ArrayBuffer(1))})
  const photo = clip('Photo').querySelector('canvas')!, poster = clip('Shot').querySelector('canvas')!
  expect(photo).toHaveAttribute('data-ready','true')
  expect(clip('Photo copy').querySelector('canvas')).toHaveAttribute('data-ready','true')
  expect(createUrl).toHaveBeenCalledTimes(2)
  expect(paintMediaFilmstrip).toHaveBeenCalledWith(poster,'video',undefined,'blob:timeline-art',
    [expect.objectContaining({time:0,pose:expect.objectContaining({mediaSeconds:0})})],expect.any(AbortSignal),expect.any(Function))
  expect(poster).toHaveAttribute('data-ready','true')
  view.rerender(<CanvasTimeline {...handlers} doc={parseCanvasDocument(editCanvasLayer(doc,'photo',{inMs:100}))} canvasId={canvasId} version={4}/>)
  expect(load).toHaveBeenCalledTimes(1)
  view.rerender(<CanvasTimeline {...handlers} doc={doc} canvasId={canvasId} version={5}/>)
  expect(signal.aborted).toBe(true); expect(revokeUrl).toHaveBeenCalledTimes(2)
  expect(clip('Photo copy').querySelector('canvas')).toBeNull()
  act(()=>receive(plans[0],'image/png',new ArrayBuffer(1)))
  expect(createUrl).toHaveBeenCalledTimes(2)
  const scopedSignal=load.mock.calls[1][2]
  mockActor=undefined
  view.rerender(<CanvasTimeline {...handlers} doc={doc} canvasId={canvasId} version={5}/>)
  expect(scopedSignal.aborted).toBe(true)
  expect(load).toHaveBeenCalledTimes(2)
})

test('filmstrip requests retain source digest and retire stale bytes when it changes without a revision change',()=>{
  const shot=(digest:string)=>from(starter,{id:'shot',kind:'video',name:'Shot',assetId:uuid(5),workspaceVideoDigest:digest})
  const first='1'.repeat(64),second='2'.repeat(64),handlers=props(),load=jest.mocked(loadFrameAssetPlans)
  const view=render(<CanvasTimeline {...handlers} doc={shot(first)} canvasId={canvasId} version={4}/>)
  const [[plans,,signal,receive]]=load.mock.calls
  expect(plans[0]).toMatchObject({kind:'video',id:uuid(5),workspaceVideoDigest:first})
  act(()=>receive(plans[0],'video/mp4',new ArrayBuffer(1)))
  view.rerender(<CanvasTimeline {...handlers} doc={shot(second)} canvasId={canvasId} version={4}/>)
  expect(signal.aborted).toBe(true);expect(revokeUrl).toHaveBeenCalledTimes(1);expect(clip('Shot').querySelector('canvas')).toBeNull()
  expect(load.mock.calls[1][0][0]).toMatchObject({workspaceVideoDigest:second})
  mockDemoSite='demo-saas-en-123';view.rerender(<CanvasTimeline {...handlers} doc={shot(first)} canvasId={canvasId} version={4}/>)
  expect(load.mock.calls[1][2].aborted).toBe(true);expect(load).toHaveBeenCalledTimes(2);expect(readDemoLocalAsset).not.toHaveBeenCalled()
})

test('demo artwork never uses a live fetch when the local source is missing',async()=>{
  mockDemoSite='demo-saas-en-123'
  const doc=from(starter,{id:'vector',name:'Local SVG',kind:'svg',assetId:uuid(4)})
  jest.mocked(readDemoLocalAsset).mockResolvedValue(undefined)
  render(<CanvasTimeline {...props()} doc={doc} canvasId={canvasId} version={1}/>)
  await waitFor(()=>expect(readDemoLocalAsset).toHaveBeenCalledWith(mockDemoSite,uuid(4)))
  expect(loadFrameAssetPlans).not.toHaveBeenCalled()
  expect(clip('Local SVG').querySelector('canvas,iframe')).toBeNull()
  expect(clip('Local SVG')).toHaveTextContent('SVG')
})

test('a workspace image and a legacy image with the same ID never share artwork or cross into demo playback',async()=>{
  const assetId=uuid(8), digest='a'.repeat(64), handlers=props(), load=jest.mocked(loadFrameAssetPlans)
  const legacy=from(starter,{id:'old',kind:'image',assetId,name:'Legacy still'})
  const mixed=(hash:string)=>from(legacy,{id:'photo',kind:'image',assetId,name:'Workspace still',workspaceImageDigest:hash})
  const view=render(<CanvasTimeline {...handlers} doc={mixed(digest)} canvasId={canvasId} version={2}/>)
  const [[plans,,signal,receive]]=load.mock.calls
  expect(plans).toEqual([{id:assetId,kind:'image',role:'media',indices:[]},
    {id:assetId,kind:'image',role:'media',indices:[],workspaceImageDigest:digest}])
  act(()=>receive(plans[1],'image/png',new ArrayBuffer(1)))
  expect(clip('Workspace still').querySelector('canvas')).toHaveAttribute('data-ready','true')
  expect(clip('Legacy still').querySelector('canvas')).toBeNull()
  view.rerender(<CanvasTimeline {...handlers} doc={mixed('b'.repeat(64))} canvasId={canvasId} version={2}/>)
  expect(signal.aborted).toBe(true); expect(revokeUrl).toHaveBeenCalledTimes(1)
  expect(clip('Workspace still').querySelector('canvas')).toBeNull()
  expect(load.mock.calls[1][0][1]).toMatchObject({workspaceImageDigest:'b'.repeat(64)})
  mockDemoSite='demo-saas-en-123'
  view.rerender(<CanvasTimeline {...handlers} doc={mixed(digest)} canvasId={canvasId} version={2}/>)
  await waitFor(()=>expect(readDemoLocalAsset).toHaveBeenCalledTimes(1)) // Legacy demo row only.
  expect(readDemoLocalAsset).toHaveBeenCalledWith(mockDemoSite,assetId); expect(load).toHaveBeenCalledTimes(2)
  expect(clip('Workspace still').querySelector('canvas')).toBeNull()
})