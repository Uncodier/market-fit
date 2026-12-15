/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto'
import { parseCanvasDocument } from '@/lib/canvas/document'
import { createSharedFrameVideoReader, loadFrameAssetPlans, loadFrameAssets, type FrameAssetPlan } from '@/lib/canvas/frame-assets'
import { maxCanvasVideoBytes } from '@/lib/canvas/source-formats'

const originalFetch = global.fetch
const bytes = Uint8Array.of(0x1a,0x45,0xdf,0xa3,0x42,0x82,4,0x77,0x65,0x62,0x6d)
const digest = createHash('sha256').update(bytes).digest('hex')
const plan: FrameAssetPlan = { id:randomUUID(), indices:[0], kind:'video', role:'media', workspaceVideoDigest:digest }
const scope = { actorId:randomUUID(), siteId:randomUUID(), canvasId:randomUUID(), version:4 }
const doc = parseCanvasDocument(`<main class="cv-stage" data-cv-runtime="1" data-width="480" data-height="320" data-duration-ms="2000"><div class="cv-layer cv-video" data-layer-id="clip" data-workspace-video="${plan.id}:${digest}"></div></main>`)
const freshSignal = () => new AbortController().signal
const ok = () => new Response(bytes, { headers:{ 'Content-Type':'video/webm' } })
const lookupFile = () => new File([bytes], 'clip.webm', { type:'video/webm' })

function deferred<T>() {
  let resolve!: (result: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return {promise,resolve}
}
function controlledFetch() {
  const pending = deferred<Response>()
  const fetch = jest.fn<Promise<Response>, Parameters<typeof global.fetch>>(() => pending.promise)
  global.fetch = fetch
  return {fetch, respond:pending.resolve}
}

afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks() })

it('makes one protected read for overlapping viewer + filmstrip consumers and gives each a transferable buffer', async () => {
  const {fetch,respond} = controlledFetch(), timeout = jest.spyOn(AbortSignal,'timeout')
  const options = { videoReader:createSharedFrameVideoReader(scope) }
  const transferred: ArrayBuffer[] = []
  const send = jest.fn((_plan: FrameAssetPlan, _mime: string, buffer: ArrayBuffer) => {
    transferred.push(structuredClone(buffer, { transfer:[buffer] }))
  })
  const filmstripPlan = {...plan,indices:[7,8]}
  const viewer = loadFrameAssets(doc,scope,freshSignal(),send,options)
  const filmstrip = loadFrameAssetPlans([filmstripPlan],{...scope},freshSignal(),send,options)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(`/api/canvases/${scope.canvasId}/versions/4/workspace-videos/${plan.id}?digest=${digest}`,
    expect.objectContaining({ mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
      headers:{'X-Canvas-Expected-Actor':scope.actorId,'X-Canvas-Expected-Site':scope.siteId} }))
  expect(timeout).toHaveBeenCalledTimes(1)
  expect(timeout.mock.calls[0][0]).toBeGreaterThan(30_000)
  respond(ok()); await Promise.all([viewer,filmstrip])
  expect(send.mock.calls.map(([p,m]) => [p.indices,m])).toEqual([[[0],'video/webm'],[[7,8],'video/webm']])
  expect(transferred.map(buffer => new Uint8Array(buffer))).toEqual([bytes,bytes])
})

it('does not retain completed authorized bytes: a subsequent denial, attachment or invalid MIME is final', async () => {
  const fetch = jest.fn(async () => ok()); global.fetch = fetch
  const getLocalVideo = jest.fn(() => undefined)
  const options = {videoReader:createSharedFrameVideoReader(scope),getLocalVideo}, send = jest.fn()
  const read = () => loadFrameAssetPlans([plan],scope,freshSignal(),send,options)
  await read()
  fetch.mockResolvedValueOnce(new Response(null,{status:403}))
    .mockResolvedValueOnce(new Response(bytes,{headers:{'Content-Disposition':'attachment', 'Content-Type':'video/webm'}}))
    .mockResolvedValueOnce(new Response(bytes,{headers:{'Content-Type':'video/mp4'}}))
  await read(); await read(); await read()
  expect(send).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(getLocalVideo).toHaveBeenCalledTimes(4) // one lookup before each remote read; none after a denial
})

it('retiring one consumer keeps the other alive, retiring the last aborts transport, and late completion cannot send', async () => {
  const {fetch,respond} = controlledFetch(), options = {videoReader:createSharedFrameVideoReader(scope)}
  const a = new AbortController(), b = new AbortController(), discarded = jest.fn(), visible = jest.fn()
  const read = (controller: AbortController, send: jest.Mock) => loadFrameAssetPlans([plan],scope,controller.signal,send,options)
  const first = read(a,discarded), second = read(b,visible)
  const transport = fetch.mock.calls[0][1]!.signal!
  a.abort(); expect(transport.aborted).toBe(false)
  respond(ok()); await Promise.all([first,second]); expect(discarded).not.toHaveBeenCalled(); expect(visible).toHaveBeenCalledTimes(1)

  const old = controlledFetch(), c = new AbortController(), stale = read(c,discarded)
  c.abort(); expect(old.fetch.mock.calls[0][1]!.signal!.aborted).toBe(true)
  // Even a transport that ignores abort cannot overwrite or remove its replacement.
  const current = controlledFetch(), live = read(b,visible)
  old.respond(ok()); await stale
  const join = read(b,visible)
  expect(current.fetch).toHaveBeenCalledTimes(1)
  current.respond(ok()); await Promise.all([live,join]); expect(discarded).not.toHaveBeenCalled(); expect(visible).toHaveBeenCalledTimes(3)
})

it('rejects mismatched actor, site, Canvas, version and disposed readers before looking up a File or starting a request', async () => {
  const {fetch,respond} = controlledFetch(), getLocalVideo = jest.fn(), videoReader = createSharedFrameVideoReader(scope)
  const options = {getLocalVideo,videoReader}, send = jest.fn()
  for (const change of [{actorId:randomUUID()},{siteId:randomUUID()},{canvasId:randomUUID()},{version:5}]) {
    await loadFrameAssetPlans([plan],{...scope,...change},freshSignal(),send,options)
  }
  expect(fetch).not.toHaveBeenCalled(); expect(getLocalVideo).not.toHaveBeenCalled()
  const pending = loadFrameAssetPlans([plan],scope,freshSignal(),send,options)
  videoReader.dispose()
  expect(fetch.mock.calls[0][1]!.signal!.aborted).toBe(true)
  respond(ok()); await pending
  await loadFrameAssetPlans([plan],scope,freshSignal(),send,options)
  expect(fetch).toHaveBeenCalledTimes(1); expect(getLocalVideo).toHaveBeenCalledTimes(1); expect(send).not.toHaveBeenCalled()
})

it('never shares between two editors, different assets/digests, legacy pins or invalid plans', async () => {
  const gate = deferred<void>(), fetch = jest.fn(async () => { await gate.promise; return ok() }); global.fetch = fetch
  const reader = createSharedFrameVideoReader(scope), send = jest.fn(), getLocalVideo = jest.fn()
  const run = (p: FrameAssetPlan, videoReader = reader) => loadFrameAssetPlans([p],scope,freshSignal(),send,{videoReader,getLocalVideo})
  const legacy = {...plan,workspaceVideoDigest:undefined}
  const pending = [run(plan),run(plan,createSharedFrameVideoReader(scope)),run({...plan,workspaceVideoDigest:'a'.repeat(64)}),
    run({...plan,id:randomUUID()}),run(legacy),run(legacy),run({...plan,workspaceImageDigest:digest}),run({...plan,workspaceVideoDigest:'bad'})]
  expect(fetch).toHaveBeenCalledTimes(6); expect(getLocalVideo).toHaveBeenCalledTimes(4)
  gate.resolve(); await Promise.all(pending); expect(send).toHaveBeenCalledTimes(6)
})

it('charges both projections for a failed shared stream and sends neither over-budget nor truncated bytes', async () => {
  const fetch = jest.fn(async () => new Response(null,{headers:{'Content-Type':'video/webm','Content-Length':String(maxCanvasVideoBytes+1)}}))
  global.fetch = fetch
  const videoReader = createSharedFrameVideoReader(scope), send = jest.fn()
  const plans = [plan,{...plan,id:randomUUID()},{...plan,id:randomUUID()}]
  const read = () => loadFrameAssetPlans(plans,scope,freshSignal(),send,{videoReader})
  await Promise.all([read(),read()])
  expect(fetch).toHaveBeenCalledTimes(2) // two failed 16 MiB reservations exhausted both 32 MiB budgets
  expect(send).not.toHaveBeenCalled()
  fetch.mockResolvedValueOnce(new Response(new ReadableStream({start(controller) { controller.enqueue(bytes); controller.error(new Error('Truncated.')) }}),
    {headers:{'content-type':'video/webm'}}))
  await loadFrameAssetPlans([plan],scope,freshSignal(),send,{videoReader}); expect(send).not.toHaveBeenCalled()
})

it('applies the per-projection cap across successful local and remote reads; never starts a third 16 MiB video', async () => {
  const large = new Uint8Array(maxCanvasVideoBytes); large.set(bytes)
  const local = {...plan,id:randomUUID(),workspaceVideoDigest:createHash('sha256').update(large).digest('hex')}
  const file = new File([large],'receipt.webm',{type:'video/webm'})
  const getLocalVideo = jest.fn((p: FrameAssetPlan) => p.id === local.id ? file : undefined)
  const remote = {...local,id:randomUUID()}
  const fetch = jest.fn(async () => new Response(large,{headers:{'Content-Type':'video/webm'}})); global.fetch = fetch
  const delivered: number[] = []
  await loadFrameAssetPlans([local,remote,{...local,id:randomUUID()}],scope,freshSignal(),(_plan,_mime,buffer) => delivered.push(buffer.byteLength),
    {getLocalVideo,videoReader:createSharedFrameVideoReader(scope)})
  expect(delivered).toEqual([maxCanvasVideoBytes,maxCanvasVideoBytes]); expect(fetch).toHaveBeenCalledTimes(1)
  expect(getLocalVideo.mock.calls.map(([p]) => p.id)).toEqual([local.id,local.id,remote.id])
})

it('sends only the matching, still eligible local upload after bounds, SHA-256 and format checks; never uses a remote fallback', async () => {
  const fetch = jest.fn(async () => ok()); global.fetch = fetch
  const file = lookupFile(), send = jest.fn()
  const read = (p: FrameAssetPlan, getLocalVideo: () => File | undefined) => loadFrameAssetPlans([p],scope,freshSignal(),send,{getLocalVideo})
  await read(plan,() => file)
  expect(send).toHaveBeenCalledWith(plan,'video/webm',expect.any(ArrayBuffer)); send.mockClear()
  await read({...plan,workspaceVideoDigest:'0'.repeat(64)},() => file)
  const invalid = 'not a video', badFile = new File([invalid],'bad.mp4',{type:'video/mp4'})
  await read({...plan,workspaceVideoDigest:createHash('sha256').update(invalid).digest('hex')},() => badFile)
  const oversized = new File([new Uint8Array(maxCanvasVideoBytes+1)],'huge.webm'), arrayBuffer = jest.spyOn(oversized,'arrayBuffer')
  await read(plan,() => oversized); expect(arrayBuffer).not.toHaveBeenCalled()
  const retired = jest.fn((): File | undefined => undefined).mockReturnValueOnce(file)
  await read(plan,retired); expect(retired).toHaveBeenCalledTimes(2)
  expect(send).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})

it('never publishes a stale File after disposal, even if its byte read ignores abort', async () => {
  const fetch = jest.fn(async () => ok()); global.fetch = fetch
  const file = lookupFile(), gate = deferred<ArrayBuffer>(), videoReader = createSharedFrameVideoReader(scope), send = jest.fn()
  jest.spyOn(file,'arrayBuffer').mockReturnValue(gate.promise)
  const pending = loadFrameAssetPlans([plan],scope,freshSignal(),send,{getLocalVideo:() => file,videoReader})
  videoReader.dispose(); gate.resolve(bytes.slice().buffer); await pending
  expect(send).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
})