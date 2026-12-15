import type { CanvasDocument } from './model-types'
import { isAssetId } from './html5-source'
import { indexedCanvasBindings } from './binding-manifest'
import { identifyCanvasUpload, isWorkspaceMediaDigest, maxCanvasImageBytes, maxCanvasVideoBytes, type CanvasBinAsset } from './source-formats'
import { containsWorkspaceMarker, workspaceMediaReferences } from './workspace-media-references'
import { sourceIndex } from './source-index'
import { inertSvg } from './projection'
import { readLimitedRequestBody } from '../http/read-limited-request-body'
import type { SharedFrameVideoReader } from './shared-frame-video-reader'

export { createSharedFrameVideoReader, type SharedFrameVideoReader } from './shared-frame-video-reader'

export type FrameAssetScope = { canvasId: string; version: number; actorId: string; siteId: string }
type Role = 'media' | 'font'
type WorkspaceDigests = Pick<CanvasBinAsset, 'workspaceVideoDigest' | 'workspaceImageDigest'>
export type FrameAssetPlan = { id: string; indices:number[]; role:Role; kind:string } & WorkspaceDigests
const MiB = 1048576
const maxPixels = 4096 * 4096
export const maxCanvasRasterBytes = maxCanvasImageBytes
const caps: Record<string,number> = {image:maxCanvasRasterBytes, svg:256*1024, video:maxCanvasVideoBytes, audio:16*MiB, font:2*MiB}

export const workspacePlanDigest = (plan: WorkspaceDigests) => plan.workspaceImageDigest ?? plan.workspaceVideoDigest
export function frameAssetKey(plan: FrameAssetPlan) {
  const digest = workspacePlanDigest(plan)
  return `${plan.kind}:${plan.id}` + (digest ? `:${digest}` : '')
}

export function frameAssetPlans(doc: CanvasDocument, includeKind: (kind: string) => boolean = () => true) {
  const requests = new Map<string,FrameAssetPlan>()
  let bindings: ReturnType<typeof indexedCanvasBindings>
  try { bindings = indexedCanvasBindings(doc) } catch { return [] }
  const legacy = new Map(bindings.map(b => [b.layer,b]))
  const workspace = new Map(workspaceMediaReferences(doc).map(b => [b.layer,b]))
  for (const [i,layer] of doc.layers.entries()) {
    const playback = workspace.get(layer.id), pin = legacy.get(layer.id), ref = playback ?? pin
    if (!ref) continue
    // A mixed or malformed layer must not fall back to its legacy endpoint.
    if (pin && containsWorkspaceMarker(sourceIndex(doc).nodes.get(layer)!)) continue
    const { id, kind } = ref
    if (!Object.hasOwn(caps,kind) || !includeKind(kind)) continue // files are pinned labels, never loaded into the frame
    const role: Role = kind === 'font' ? 'font' : 'media'
    const plan: FrameAssetPlan = { id,kind,role,indices:[i] }
    if (playback?.kind === 'video') plan.workspaceVideoDigest = playback.digest
    if (playback?.kind === 'image') plan.workspaceImageDigest = playback.digest
    const key = frameAssetKey(plan), existing = requests.get(key)
    if (existing) existing.indices.push(i)
    else requests.set(key,plan)
  }
  return [...requests.values()].slice(0,64)
}

function pixels(width:number,height:number) {
  if (!width || !height || width*height > maxPixels || Math.max(width,height)>16384) throw new Error('Unsupported decoded dimensions.')
}
function checkRaster(bytes: Uint8Array, mime:string) {
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const s = (i:number,n:number) => String.fromCharCode(...bytes.subarray(i,i+n))
  if (mime === 'image/png') {
    if (s(12,4) !== 'IHDR') throw new Error('Missing PNG dimensions.')
    pixels(v.getUint32(16),v.getUint32(20))
    for (let i=8; i+12 <= bytes.length;) {
      const j = i+12+v.getUint32(i)
      if (j>bytes.length || s(i+4,4)==='acTL') throw new Error('Invalid or animated PNG.')
      if (s(i+4,4)==='IEND') return
      i=j
    }
  }
  if (mime === 'image/jpeg') {
    for (let i=2; i+4 < bytes.length;) {
      if (bytes[i++] !== 255) break
      while(bytes[i] === 255) i++
      const marker=bytes[i++]; if (marker===0xda || marker===0xd9) break
      const len=v.getUint16(i); if(len < 2 || i+len > bytes.length) break
      if ([0xc0,0xc1,0xc2].includes(marker)) { pixels(v.getUint16(i+3),v.getUint16(i+5)); return }; i+=len
    }
  }
  if (mime === 'image/webp') {
    const u24=(i:number) => bytes[i]+256*bytes[i+1]+65536*bytes[i+2]
    if (s(12,4)==='VP8X' && !(bytes[20]&2)) { pixels(1+u24(24),1+u24(27)); return }
    if (s(12,4)==='VP8 ' && bytes[23]===157 && bytes[24]===1 && bytes[25]===42) {pixels(v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff);return}
    if (s(12,4)==='VP8L' && bytes[20]===47) { const dims=v.getUint32(21,true); pixels(1+(dims&0x3fff),1+((dims>>>14)&0x3fff)); return }
  }
  throw new Error('Unsupported or unbounded raster format.')
}

/** Trusted host byte boundary. No media URLs or credentials are sent into the frame. */
export function frameAssetBytes(kind:string,mime:string,bytes:Uint8Array): ArrayBuffer {
  if (!Object.hasOwn(caps,kind) || bytes.length === 0 || bytes.length>caps[kind] || identifyCanvasUpload(bytes,mime).mime !== mime) throw new Error('Unsupported asset bytes.')
  if (kind==='svg' && mime==='image/svg+xml') {
    return new TextEncoder().encode(inertSvg(new TextDecoder('utf-8',{fatal:true}).decode(bytes))).buffer
  }
  if (kind==='image') checkRaster(bytes,mime)
  else if (kind==='font' && ['font/woff','font/woff2'].includes(mime)) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    if (bytes.length<44 || view.getUint32(8)!==bytes.length || !view.getUint16(12) || view.getUint32(16)>8*MiB || !view.getUint32(16)) throw new Error('Unsupported decoded font size.')
  } else if (!(kind==='video' && ['video/mp4','video/webm'].includes(mime) || kind==='audio' && ['audio/mpeg','audio/wav','audio/mp4','audio/webm','audio/ogg'].includes(mime))) throw new Error('Attachment is not renderable.')
  // Copy exactly this view, including when passed a Node Buffer/pooled subarray.
  return new Uint8Array(bytes).buffer
}

export type AssetReceiver = (plan: FrameAssetPlan, mime: string, bytes: ArrayBuffer) => void

export type FrameAssetReadOptions = {
  videoReader?: SharedFrameVideoReader
  /** Only the immutable File from this editor's confirmed upload, before its pin has been saved. */
  getLocalVideo?: (plan: FrameAssetPlan, scope: FrameAssetScope) => File | undefined
}

export function loadFrameAssets(doc: CanvasDocument, scope: FrameAssetScope, signal: AbortSignal, send: AssetReceiver, options?: FrameAssetReadOptions) {
  return loadFrameAssetPlans(frameAssetPlans(doc),scope,signal,send,options)
}

async function readRemote(path: string, scope: FrameAssetScope, limit: number, signal: AbortSignal, timeout: number) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
  let response: Response
  try {
    response = await fetch(path,{ credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{'X-Canvas-Expected-Actor':scope.actorId,'X-Canvas-Expected-Site':scope.siteId},signal:deadline })
  } catch { return null } // No response body was consumed.
  if (!response.ok || /^attachment\b/i.test(response.headers.get('content-disposition') ?? '') || deadline.aborted) {
    await response.body?.cancel()
    return null
  }
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const raw = await readLimitedRequestBody(response,limit)
  deadline.throwIfAborted()
  return { mime, raw }
}

async function readLocalVideo(file: File, digest: string, limit: number, signal: AbortSignal) {
  if (!(file instanceof File) || !file.size || file.size > limit) throw new Error('Unsupported local video size.')
  const buffer = await file.arrayBuffer()
  signal.throwIfAborted()
  if (buffer.byteLength !== file.size) throw new Error('Incomplete local video.')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))
  if (Array.from(hash, byte => byte.toString(16).padStart(2,'0')).join('') !== digest) throw new Error('Local video does not match the upload receipt.')
  const raw = new Uint8Array(buffer)
  return { raw, mime:identifyCanvasUpload(raw,file.type).mime }
}

/** Use only the selected local upload or the same-origin revision route, under one budget per projection. */
export async function loadFrameAssetPlans(plans: readonly FrameAssetPlan[], scope: FrameAssetScope, signal: AbortSignal, send: AssetReceiver,
  {videoReader, getLocalVideo}: FrameAssetReadOptions = {}) {
  if (![scope.canvasId,scope.siteId,scope.actorId].every(isAssetId) || !Number.isSafeInteger(scope.version) || scope.version<1) return
  if (videoReader) {
    if (!videoReader.matches(scope)) return
    signal = AbortSignal.any([signal,videoReader.signal])
  }
  let room=32*MiB, transferred=0
  for (const plan of plans.slice(0,64)) {
    if (signal.aborted || !room) return
    if (!isAssetId(plan.id) || !Object.hasOwn(caps,plan.kind)) continue
    try {
      const {workspaceVideoDigest,workspaceImageDigest} = plan
      if (workspaceVideoDigest !== undefined && (plan.kind !== 'video' || plan.role !== 'media' || !isWorkspaceMediaDigest(workspaceVideoDigest))) continue
      if (workspaceImageDigest !== undefined && (plan.kind !== 'image' || plan.role !== 'media' || !isWorkspaceMediaDigest(workspaceImageDigest))) continue
      const digest = workspacePlanDigest(plan)
      const path=`/api/canvases/${scope.canvasId}/versions/${scope.version}/` + (digest ? `workspace-${plan.kind}s/${plan.id}?digest=${digest}` : `assets/${plan.id}`)
      const perRead=Math.min(room,caps[plan.kind])
      // Every consumer reserves its own budget, even when the underlying download is shared.
      room-=perRead
      const local = workspaceVideoDigest ? getLocalVideo?.(plan,scope) : undefined
      // Workspace image/video verification has a 30s server budget; leave time for delivery as well.
      const fetchBytes = (readSignal: AbortSignal) => readRemote(path,scope,perRead,readSignal,digest ? 60_000 : 12_000)
      const result = local && workspaceVideoDigest ? await readLocalVideo(local,workspaceVideoDigest,perRead,signal)
        : videoReader && workspaceVideoDigest ? await videoReader.read(scope,path,perRead,signal,fetchBytes) : await fetchBytes(signal)
      if (!result) { room+=perRead; continue } // A denied response wasn't read.
      const {raw,mime} = result
      room+=perRead-raw.byteLength
      if (signal.aborted) return
      if (local && getLocalVideo?.(plan,scope) !== local) continue
      // frameAssetBytes creates an independent transfer buffer; never detach a shared view.
      const bytes=frameAssetBytes(plan.kind,mime,raw)
      if (transferred+bytes.byteLength<=32*MiB && !signal.aborted) { transferred+=bytes.byteLength; send(plan,mime,bytes) }
    } catch { /* Per-layer fallback remains visible. Never retry with an authored/signed URL. */ }
  }
}