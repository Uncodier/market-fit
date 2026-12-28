import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { configuredApiUrl } from '@/lib/http/api-proxy-security'
import { generatePublicAccessToken } from '@/app/documents/public-token'
import { renderFinal, type Archive } from './pdf'

export function signingKey() {
  const key=process.env.CONTRACT_SIGNING_KEY
  if (!key || !/^[A-Za-z0-9_-]{43,128}$/.test(key)) throw Error('Signing unavailable')
  return key
}

// Server-only, anonymous PostgREST connection. Each allowlisted operation needs
// the server capability AND its own independently checked proof or queue claim.
export async function gateway<T>(name:'contract_dispatch'|'contract_recipient'|'contract_payment_links',args:Record<string,unknown>) {
  const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(url,init)=>fetch(url,{...init,cache:'no-store',redirect:'error'})},
  })
  const {data,error}=await db.rpc(name,{...args,p_key:signingKey()}).abortSignal(AbortSignal.timeout(14000))
  if (error) throw Error('Signing operation unavailable')
  return data as T
}

export async function notice(to:string,purpose:string,value:string,operationId:string=randomUUID()) {
  const url=configuredApiUrl(null,'/api/internal/transactional-email')
  const key=process.env.TRANSACTIONAL_EMAIL_SERVICE_KEY || process.env.SERVICE_API_KEY
  if (!key || !url) return false
  try {
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-api-key':key},
      signal:AbortSignal.timeout(24000),redirect:'error',cache:'no-store',
      body:JSON.stringify({kind:'contract',operationId,purpose,to,value})})
    if (response.status!==202) return false
    const receipt=await response.json()
    return receipt?.success===true && receipt.operationId===operationId
  } catch {return false}
}

export async function processEnvelope(id:string|null) {
  const dispatch=<T>(p_op:string,p_data:Record<string,unknown>={},p_id:string|null=id)=>
    gateway<T>('contract_dispatch',{p_op,p_data,p_id})
  if (!id) await dispatch('sweep')
  const archive=await dispatch<Archive|null>('finalize')
  let processed=0, issues=0
  let archived=false
  if (archive) {
    try {
      const file=await renderFinal(archive)
      await dispatch('archive',{file,digest:archive.digest},archive.id)
      archived=true
    } catch { issues++ }
  }
  // Bound concurrent messages and leave the rest durably queued for the worker.
  for (let batch=0;batch<3;batch++) {
    const queue=[]
    for (let n=0;n<4;n++) {
      const token=generatePublicAccessToken()
      const claim=await dispatch<{id:string;purpose:string;to:string}|null>('claim',{token})
      if (!claim) break
      queue.push({claim,token})
    }
    await Promise.all(queue.map(async ({claim,token})=>{
      const ok=await notice(claim.to,claim.purpose,token,claim.id)
      if (!ok) issues++
      await dispatch('receipt',{ok},claim.id)
      processed++
    }))
    if (queue.length<4) break
  }
  return {processed,issues,archived}
}