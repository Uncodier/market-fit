import type { CanvasDocument } from './model-types'
import { isAssetId } from './html5-source'
import { indexedCanvasBindings } from './binding-manifest'
import { identifyCanvasUpload, isWorkspaceVideoDigest, maxCanvasVideoBytes } from './source-formats'
import { workspaceVideoMarker, workspaceVideoReferences } from './workspace-video-references'
import { attr, descendants, sourceIndex } from './source-index'
import { inertSvg } from './projection'
import { readLimitedRequestBody } from '../http/read-limited-request-body'

export type FrameAssetScope = { canvasId: string; version: number; actorId: string; siteId: string }
type Role = 'media' | 'font'
export type FrameAssetPlan = { id: string; indices:number[]; role:Role; kind:string; workspaceVideoDigest?:string }
const MiB = 1048576
const maxPixels = 4096 * 4096
export const maxCanvasRasterBytes = 8*MiB
const caps: Record<string,number> = {image:maxCanvasRasterBytes, svg:256*1024, video:maxCanvasVideoBytes, audio:16*MiB, font:2*MiB}
export function frameAssetPlans(doc: CanvasDocument, includeKind: (kind: string) => boolean = () => true) {
  const requests = new Map<string,FrameAssetPlan>()
  let bindings: ReturnType<typeof indexedCanvasBindings>
  try { bindings = indexedCanvasBindings(doc) } catch { return [] }
  const legacy = new Map(bindings.map(b => [b.layer,b]))
  const workspace = new Map(workspaceVideoReferences(doc).map(b => [b.layer,b]))
  for (const [i,layer] of doc.layers.entries()) {
    const video = workspace.get(layer.id), pin = legacy.get(layer.id)
    if (!video && !pin) continue
    if (pin && /data-workspace-video/i.test(doc.source.slice(layer.range.start,layer.range.end))) {
      // A mixed or malformed layer must not fall back to its legacy endpoint.
      const root = sourceIndex(doc).nodes.get(layer)!
      if ([root,...descendants(root)].some(el => attr(el,workspaceVideoMarker) !== undefined)) continue
    }
    const { id, kind } = video ? { id:video.id,kind:'video' } : pin!
    if (!Object.hasOwn(caps,kind) || !includeKind(kind)) continue // files are pinned labels, never loaded into the frame
    const role: Role = kind === 'font' ? 'font' : 'media'
    const key = `${id}:${kind}:${video?.digest ?? ''}`, plan = requests.get(key) ?? {id,indices:[],role,kind,...(video && {workspaceVideoDigest:video.digest})}
    plan.indices.push(i); requests.set(key,plan)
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

type AssetReceiver = (plan: FrameAssetPlan, mime: string, bytes: ArrayBuffer) => void

export function loadFrameAssets(doc: CanvasDocument, scope: FrameAssetScope, signal: AbortSignal, send: AssetReceiver) {
  return loadFrameAssetPlans(frameAssetPlans(doc),scope,signal,send)
}

/** Read only same-origin revision media, with the same cumulative budget for every consumer. */
export async function loadFrameAssetPlans(plans: readonly FrameAssetPlan[], scope: FrameAssetScope, signal: AbortSignal, send: AssetReceiver) {
  if (![scope.canvasId,scope.siteId,scope.actorId].every(isAssetId) || !Number.isSafeInteger(scope.version) || scope.version<1) return
  let room=32*MiB, transferred=0
  for (const plan of plans.slice(0,64)) {
    if (signal.aborted || !room) return
    if (!isAssetId(plan.id) || !Object.hasOwn(caps,plan.kind)) continue
    try {
      const digest = plan.workspaceVideoDigest
      if (digest !== undefined && (plan.kind !== 'video' || plan.role !== 'media' || !isWorkspaceVideoDigest(digest))) continue
      const path=`/api/canvases/${scope.canvasId}/versions/${scope.version}/` + (digest ? `workspace-videos/${plan.id}?digest=${digest}` : `assets/${plan.id}`)
      const response=await fetch(path,{ credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
        headers:{'X-Canvas-Expected-Actor':scope.actorId,'X-Canvas-Expected-Site':scope.siteId},signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]) })
      if (!response.ok) { await response.body?.cancel(); continue }
      if (/^attachment\b/i.test(response.headers.get('content-disposition') ?? '')) { await response.body?.cancel(); continue }
      const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
      const perRead=Math.min(room,caps[plan.kind])
      // A failed/truncated stream still consumed budget; reserve before reading.
      room-=perRead
      const raw=await readLimitedRequestBody(response,perRead)
      room+=perRead-raw.byteLength
      const bytes=frameAssetBytes(plan.kind,mime,raw)
      if (transferred+bytes.byteLength<=32*MiB && !signal.aborted) { transferred+=bytes.byteLength; send(plan,mime,bytes) }
    } catch { /* Per-layer fallback remains visible. Never retry with an authored/signed URL. */ }
  }
}