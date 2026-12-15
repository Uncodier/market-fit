import 'server-only'
import {createClient} from '@supabase/supabase-js'
import {isUserClientKey} from '@/lib/auth/delegated-user'
import { readLimitedRequestBody } from '@/lib/http/read-limited-request-body'
import type { BindingAttestation } from './binding-challenge'

function attesterConfig(){
  const token=process.env.CANVAS_SOURCE_ATTESTER_JWT
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!isUserClientKey(key)||!token||token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))throw Error('Attester unavailable.')
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'))
  if(claims.role!=='canvas_source_attester'||!Number.isSafeInteger(claims.exp)||claims.exp<=Date.now()/1000)throw Error('Attester unavailable.')
  const url=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'')
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Attester unavailable.')
  return { url, key, token }
}

/** Local preflight only. It does not verify the signature or grant upload permission. */
export function sourceAttesterConfigured(): boolean {
  try { attesterConfig(); return true } catch { return false }
}

/** Each closure permits exactly ONE purpose-specific RPC. The gateway verifies the JWT and SQL enforces grants. */
function attesterFor(rpc: 'canvas_attest_source' | 'canvas_attest_bindings'){
  const { url, key, token } = attesterConfig()
  return createClient(url.origin,key,{accessToken:async()=>token,global:{fetch:async(input,init)=>{
    if(new URL(String(input)).href!==`${url.origin}/rest/v1/rpc/${rpc}`||init?.method!=='POST')throw Error('Attestation scope denied.')
    const res = await fetch(input,{...init,cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)})
    // Both RPCs return a scalar boolean. Never buffer an unexpected diagnostic
    // (which could contain private data) in the SDK or pass it to callers.
    if (!res.ok || res.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      await res.body?.cancel(); throw Error('Attester unavailable.')
    }
    const value: unknown = JSON.parse(new TextDecoder().decode(await readLimitedRequestBody(res,64)))
    return Response.json(value === true)
  }}})
}

export const sourceAttester = () => attesterFor('canvas_attest_source')

/** No general client, credentials, markup or backend diagnostics leave the adapter. */
export async function attestBindings(args: BindingAttestation): Promise<boolean> {
  if (process.env.CANVAS_BINDING_ATTESTATION_ENABLED !== 'true') return false
  try {
    const { data, error } = await attesterFor('canvas_attest_bindings').rpc('canvas_attest_bindings', args)
    return !error && data === true
  } catch { return false }
}