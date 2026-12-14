import { createHash } from 'node:crypto'
import { z } from 'zod'
import { withCanvasAccess, canvasJson, fail, requireUuid } from '@/lib/canvas/api/server'
import { queryParams } from '@/lib/canvas/api/input'
import { assetKind, identifyCanvasUpload } from '@/lib/canvas/source-formats'
import { readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { sourceAttester } from '@/lib/canvas/media/attestation'
import type { CanvasMediaRpcArgs } from '@/lib/canvas/media/rpc-types'
export { listLibraryAssets as GET } from '@/lib/canvas/media/library-catalog'

const generationProof = z.object({ id: z.string().uuid(), version: z.string().max(200).regex(/\S/) }).strict()

const limit = 100 * 1024 * 1024

export function POST(request: Request) {
  return withCanvasAccess(request, async ({db,siteId,userId}) => {
    queryParams(request,[])
    if(process.env.CANVAS_SOURCE_ATTESTATION_ENABLED!=='true')fail('unavailable')
    const assetId = requireUuid(request.headers.get('idempotency-key'))
    let name: string
    try { name = decodeURIComponent(request.headers.get('x-canvas-filename') ?? '').trim() } catch { return fail('invalid_input') }
    if (!name || name.length>200 || /[\x00-\x1f\x7f]/.test(name)) fail('invalid_input')
    // Check capability before buffering even one media body. Never fetch a URL provided by the uploader.
    const check = await db.rpc('canvas_source_library',{p_site_id:siteId,p_query:'',p_limit:1})
    if (check.error) fail('unavailable'); if (check.data?.can_upload !== true) fail('forbidden')
    let bytes: Uint8Array
    try { bytes=await readLimitedRequestBody(request,limit) } catch(error) { return fail(error instanceof RequestBodyTooLargeError?'payload_too_large':'invalid_input') }
    if (!bytes.length) fail('invalid_input')
    const {mime,ext}=identifyCanvasUpload(bytes,request.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '')
    const digest=createHash('sha256').update(bytes).digest('hex')
    const {data,error}=await db.rpc('canvas_admit_source',{p_site_id:siteId,p_asset_id:assetId,p_name:name,p_digest:digest,p_ext:ext,p_mime:mime,p_size:bytes.length})
    if (error) fail(error.code==='42501'?'forbidden':'unavailable')
    if (data?.error?.code==='forbidden') fail('forbidden')
    if (data?.id!==assetId || data?.name!==name || data?.mime!==mime) fail('asset_unavailable')
    const key=`${siteId}/${assetId}/${digest}.${ext}`
    const bucket=db.storage.from('canvas-sources')
    const uploaded=await bucket.upload(key,Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength),{contentType:mime,cacheControl:'0',upsert:false})
    if (uploaded.error?.status === 401 || uploaded.error?.status === 403) fail('forbidden')
    const source = { p_site_id: siteId, p_asset_id: assetId }
    const generation = await db.rpc('canvas_source_generation', source)
    if (generation.error !== null) fail(generation.error?.code === '42501' ? 'forbidden' : 'unavailable')
    const proof = generationProof.safeParse(generation.data)
    if (!proof.success) fail('unavailable')
    {
      // Reconcile only this immutable, user-scoped key; stop reading as soon as
      // the response exceeds the bytes admitted for THIS operation.
      const readOptions = {cache:'no-store', redirect:'error', signal:AbortSignal.any([request.signal,AbortSignal.timeout(30_000)])} satisfies RequestInit
      const existing=await bucket.download(key,{},readOptions).asStream()
      if (existing.error || !existing.data) fail('unavailable')
      const reader=existing.data.getReader(), hash=createHash('sha256')
      let size=0
      try {
        for (;;) {
          const {done,value}=await reader.read()
          if (done) break
          size+=value.byteLength
          if (size>bytes.length) { await reader.cancel(); fail('unavailable') }
          hash.update(value)
        }
      } finally { reader.releaseLock() }
      if (size!==bytes.length || hash.digest('hex')!==digest) fail('unavailable')
    }
    // The attester confirms the bytes for this prepared slot, not the user's authority.
    const slot = { ...source, p_object: proof.data.id, p_generation: proof.data.version } satisfies CanvasMediaRpcArgs['canvas_verify_source']
    const attested = await sourceAttester().rpc('canvas_attest_source', {
      ...slot, p_actor: userId, p_digest: digest, p_mime: mime, p_size: bytes.length,
    })
    if (attested.error !== null || attested.data !== true) fail('unavailable')

    // Consume the same proof under the original user's current RLS and generation checks.
    const verified = await db.rpc('canvas_verify_source', slot)
    if (verified.error !== null) fail(verified.error?.code === '42501' ? 'forbidden' : 'unavailable')
    if (verified.data !== true) fail('unavailable')
    return canvasJson({id:assetId,name,mime,kind:assetKind(mime)},201)
  })
}