import 'server-only'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {withCanvasAccess,protectedHeaders,canvasJson,fail,requireUuid,requireVersion,type CanvasAccess} from '../api/server'
import {queryParams} from '../api/input'
import {identifyCanvasUpload} from '../source-formats'
import {mediaCursor,mediaLayer,referencePage} from './contracts'
import {readLimitedRequestBody} from '@/lib/http/read-limited-request-body'

type Params={canvasId:string;version:string}
type Ctx<T>={params:Promise<Params&T>}
const root=(a:CanvasAccess,p:Params)=>({p_site_id:a.siteId,p_canvas_id:requireUuid(p.canvasId),p_version:requireVersion(p.version)})
function layer(id:string){return mediaLayer.safeParse(id).success?id:fail('invalid_input')}
function ms(n:string|null){return n===null?null:/^(0|[1-9][0-9]{0,6})$/.test(n)&&Number(n)<=7200000?Number(n):fail('invalid_input')}
async function rpc(a:CanvasAccess,name:string,args:Record<string,unknown>){
  const {data,error}=await a.db.rpc(name,args)
  if(error) fail(error.code==='42501'?'forbidden':'unavailable')
  if(data?.error) fail(data.error.code==='invalid_input'?'invalid_input':data.error.code==='not_found'?'not_found':'unavailable')
  return data
}
function binary(bytes:Uint8Array,mime:string,attach=false){return new Response(new Uint8Array(bytes).buffer,{headers:{...protectedHeaders,'Content-Type':mime,
  'Content-Length':String(bytes.length),'Content-Security-Policy':"sandbox; default-src 'none'; frame-ancestors 'none'",'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Disposition':attach?'attachment; filename="attachment"':'inline'}})}
const pin=z.object({digest:z.string().regex(/^[a-f0-9]{64}$/),ext:z.string().regex(/^[a-z0-9]{1,8}$/),bytes:z.number().int().min(1).max(104857600),mime:z.string().max(80)})
export const readAsset=(req:Request,ctx:Ctx<{assetId:string}>)=>withCanvasAccess(req,async a=>{
  queryParams(req,[]);const p=await ctx.params,id=requireUuid(p.assetId),args={...root(a,p),p_asset_id:id}
  const checked=()=>rpc(a,'canvas_asset_pin',args).then(v=>pin.parse(v)), s=await checked()
  const opts={cache:'no-store',redirect:'error',signal:AbortSignal.any([req.signal,AbortSignal.timeout(30000)])} satisfies RequestInit
  const object=await a.db.storage.from('canvas-sources').download(`${a.siteId}/${id}/${s.digest}.${s.ext}`,{},opts).asStream()
  if(object.error || !object.data)fail('not_found')
  const bytes=await readLimitedRequestBody(new Response(object.data),s.bytes),sniff=identifyCanvasUpload(bytes,s.mime)
  if(bytes.length!==s.bytes || createHash('sha256').update(bytes).digest('hex')!==s.digest || sniff.mime!==s.mime || sniff.ext!==s.ext) fail('not_found')
  // ACL or object generation may have changed while the bounded stream was read.
  if(JSON.stringify(await checked())!==JSON.stringify(s))fail('not_found')
  return binary(bytes,s.mime,s.mime.startsWith('application/'))
})
export const readReferences=(req:Request,ctx:Ctx<{layerId:string}>)=>withCanvasAccess(req,async a=>{
  if(!a.features.media)fail('not_found');const p=await ctx.params,q=queryParams(req,['from_ms','to_ms','cursor']),from=ms(q.get('from_ms')),to=ms(q.get('to_ms')),cursor=q.get('cursor')
  if(from!==null&&to!==null&&from>=to||cursor!==null&&!mediaCursor.safeParse(cursor).success)fail('invalid_input')
  return canvasJson(referencePage.parse(await rpc(a,'canvas_media_references',{...root(a,p),p_layer_id:layer(p.layerId),p_from_ms:from,p_to_ms:to,p_cursor:cursor})))
})
export const readFrame=(req:Request,ctx:Ctx<{layerId:string;referenceId:string}>)=>withCanvasAccess(req,async a=>{
  if(!a.features.media)fail('not_found');queryParams(req,[]);const p=await ctx.params
  const {jpeg,sha256}=z.object({jpeg:z.string().min(8).max(1398104).regex(/^[A-Za-z0-9+/]+={0,2}$/),sha256:z.string().regex(/^[0-9a-f]{64}$/)})
    .parse(await rpc(a,'canvas_media_frame',{...root(a,p),p_layer_id:layer(p.layerId),p_reference_id:requireUuid(p.referenceId)}))
  const bytes=Buffer.from(jpeg,'base64');if(bytes.length>1048576||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9||createHash('sha256').update(bytes).digest('hex')!==sha256)fail('unavailable')
  return binary(bytes,'image/jpeg')
})