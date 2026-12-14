import {createHttp,validId,validVersion,type CanvasTransportScope,CanvasApiError} from '../transport/http'
import {mediaCursor,mediaLayer,referencePage} from './contracts'
import {readLimitedRequestBody} from '@/lib/http/read-limited-request-body'
export type ClipScope=CanvasTransportScope&{canvasId:string;version:number;layerId:string}
function path(s:ClipScope){if(!mediaLayer.safeParse(s.layerId).success)throw new CanvasApiError('invalid_input');return `/api/canvases/${validId(s.canvasId)}/versions/${validVersion(s.version)}/layers/${s.layerId}/references`}
export function getCanvasMediaReferences(s:ClipScope,query:{cursor?:string;from_ms?:number;to_ms?:number},signal:AbortSignal){
  const q=new URLSearchParams();if(query.cursor!==undefined)q.set('cursor',mediaCursor.parse(query.cursor))
  for(const k of ['from_ms','to_ms'] as const){const n=query[k];if(n!==undefined){if(!Number.isInteger(n)||n<0||n>7200000)throw new CanvasApiError('invalid_input');q.set(k,String(n))}}
  return createHttp(s).read(path(s)+(q.size?'?'+q:''),referencePage,signal)
}
export async function readCanvasFrame(s:ClipScope,referenceId:string,signal:AbortSignal){
  const res=await fetch(`${path(s)}/${validId(referenceId)}/frame`,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',
    headers:{'X-Canvas-Expected-Site':validId(s.siteId),'X-Canvas-Expected-Actor':validId(s.actorId)},signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
  if(!res.ok||res.headers.get('content-type')!=='image/jpeg'){await res.body?.cancel();throw new CanvasApiError('not_found')}
  const bytes=await readLimitedRequestBody(res,1048576);return new Blob([new Uint8Array(bytes)],{type:'image/jpeg'})
}