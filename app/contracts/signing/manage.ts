'use server'

import { after } from 'next/server'
import { z } from 'zod'
import { authorized } from '../access'
import { readContract } from '../actions'
import { type Scope, type Result } from '../model'
import { processEnvelope, signingKey } from './gateway'
import { consent, prepare, type Directory, type Envelope, type Preparation, type Invoice } from './schema'
import { previewReceipt,renderAgreement,renderPartial } from './pdf'

const reference=z.object({id:z.string().uuid(),revision:z.number().int().positive()})
const request=reference.extend({op:z.enum(['status','void','remind','original','document','partial','final','activate','milestone','invoices']),
  position:z.number().int().min(1).max(12).optional()}).strict()
type Managed = { envelope?:Envelope|null; file?:string; invoices?:Invoice[] }
const unavailable='Cannot confirm this operation. Refresh and check the current revision and delivery status.'

export async function recipientDirectory(scope:Scope,input:z.infer<typeof reference>) {
  const parsed=reference.strict().safeParse(input)
  if (!parsed.success) return {error:unavailable} as const
  return authorized<Directory>(scope,async db=>{
    const {id,revision}=parsed.data
    const {data,error}=await db.rpc('contract_recipient_profiles',{
      p_key:process.env.CONTRACT_SIGNING_KEY ? signingKey() : '',p_site:scope.site,p_id:id,p_revision:revision,
    })
    if (error || !Array.isArray(data?.leads) || !Array.isArray(data?.suppliers) || !Array.isArray(data?.employees)) return {error:unavailable}
    return {data}
  })
}

export async function manage(scope:Scope,input:z.infer<typeof request>):Promise<Result<Managed>> {
  const parsed=request.safeParse(input)
  if (!parsed.success) return {error:unavailable}
  const {id,revision,op,position}=parsed.data
  return authorized<Managed>(scope,async db=>{
    const args={p_key:signingKey(),p_site:scope.site,p_id:id,p_revision:revision}
    if (op==='partial') {
      const {data,error}=await db.rpc('contract_signature_preview',args)
      if (error || !data?.parties?.length) return {error:unavailable}
      return {data:{file:await renderPartial(data)}}
    }
    const base={...args,p_op:op}
    if (['invoices','activate','milestone'].includes(op)) {
      const {data,error}=await db.rpc('contract_billing',base)
      if (error || !Array.isArray(data?.invoices)) return {error:'Billing not confirmed. Recheck source, owner permissions, dates and existing conversions.'}
      if (op!=='invoices' && data.id) after(async()=>{ await processEnvelope(data.id).catch(()=>null) })
      return {data:{invoices:data.invoices}}
    }
    const {data,error}=await db.rpc('contract_management',{...base,p_position:position ?? null})
    if (error) return {error:unavailable}
    if (op==='remind' && data?.id) after(async()=>{await processEnvelope(data.id).catch(()=>null)})
    if (['document','final','original'].includes(op)) return typeof data==='string' ? {data:{file:data}} : {error:unavailable}
    return {data:{envelope:data}}
  })
}

export async function prepareAgreement(scope:Scope,input:Preparation,confirm?:string):Promise<Result<{document?:string;digest:string;receipt?:string;pages:number;sent:boolean}>> {
  const parsed=prepare.safeParse(input)
  if (!parsed.success) return {error:parsed.error.issues[0].message}
  const v=parsed.data
  const result=await readContract(scope,v.id)
  if (!result.data) return {error:result.error || unavailable}
  const row=result.data
  if (v.plan.mode!=='none' && (!row.terms || (v.plan.mode==='quote' ? !row.quotation_id : !row.subscription_id))) return {error:'Invalid billing source.'}
  if (v.plan.mode==='subscription' && v.plan.payer) return {error:'Existing plans use their own renewal payment links.'}
  if (v.plan.deposit<100 && (v.plan.mode!=='quote' || row.terms?.lines?.some(line=>line.recurring))) return {error:'Deposits require a one-time quotation.'}
  if (v.plan.mode==='quote' && row.terms?.lines?.some(line=>line.recurring) && (row.terms.discount || row.terms.tax)) {
    return {error:'Allocate discounts and taxes per recurring line before activation.'}
  }
  let rendered
  try {rendered=await renderAgreement(row,v)} catch {return {error:'Check the current review revision, supported fonts, static PDF, page bounds and overlapping fields.'}}
  let receipt:string
  try {receipt=previewReceipt(signingKey(),scope.actor,scope.site,v,rendered.digest)} catch {return {error:'Signing is not configured for this environment.'}}
  if (confirm===undefined) return {data:{...rendered,receipt,sent:false}}
  if (confirm!==receipt) return {error:'Preview changed. Review it again.'}
  return authorized(scope,async db=>{
    const {data,error}=await db.rpc('contract_freeze',{p_key:signingKey(),p_site:scope.site,p_id:v.id,p_revision:v.revision,
      p_data:{...v,...rendered,consent}})
    if (error || !data) return {error:unavailable}
    after(async()=>{await processEnvelope(data).catch(()=>null)})
    return {data:{sent:true,digest:rendered.digest,pages:rendered.pages}}
  })
}