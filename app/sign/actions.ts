'use server'

import { after } from 'next/server'
import { cookies } from 'next/headers'
import { randomInt } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { generatePublicAccessToken } from '@/app/documents/public-token'
import { gateway, notice, processEnvelope } from '@/app/contracts/signing/gateway'
import { renderFinal } from '@/app/contracts/signing/pdf'
import { decision, token, type Decision, type Invoice, type Recipient } from '@/app/contracts/signing/schema'
import type { Result } from '@/app/contracts/model'

const failure='This link, code or session is unavailable. Check your latest email or request a new invitation.'
async function allowed(value:string) {
  return token.safeParse(value).success && !(await cookies()).has('market_fit_demo_site_id')
}
function recipient<T>(p_token:string,p_op:string,p_data:object={}) {
  return gateway<T>('contract_recipient',{p_token,p_op,p_data})
}
export async function requestCode(invitation:string) {
  try {
    if (!await allowed(invitation)) return false
    const code=String(randomInt(100000000)).padStart(8,'0')
    const {to}=await recipient<{to:string}>(invitation,'challenge',{code})
    return await notice(to,'verify',code)
  } catch {return false}
}
export async function verifyCode(invitation:string,code:string):Promise<Result<string>> {
  try {
    if (!await allowed(invitation) || !z.string().regex(/^\d{8}$/).safeParse(code).success) return {error:failure}
    const session=generatePublicAccessToken()
    const result=await recipient<{verified:boolean}>(invitation,'verify',{code,session})
    return result.verified ? {data:session} : {error:failure}
  } catch {return {error:failure}}
}
export async function inspect(session:string):Promise<Result<Recipient & {invoices:Invoice[]}>> {
  try {
    if (!await allowed(session)) return {error:failure}
    const data=await recipient<Recipient>(session,'read')
    const invoices=data.payer && data.final ? await gateway<Invoice[]>('contract_payment_links',{p_session:session}).catch(()=>[]) : []
    return {data:{...data,invoices}}
  } catch {return {error:failure}}
}
export async function signedCopy(session:string) {
  try {return await allowed(session) ? await recipient<string>(session,'download') : null} catch {return null}
}

async function validateAnswers(row:Recipient,answers:string[]) {
  if (answers.length!==row.fields.length || JSON.stringify(answers).length>165000) throw Error()
  const clean:string[]=[]
  for (const [i,f] of row.fields.entries()) {
    const value=answers[i].trim()
    if (f.type==='date') clean.push(new Date().toISOString().slice(0,10))
    else if (f.type==='signature' && value.startsWith('data:image/png;base64,')) {
      const img=sharp(Buffer.from(value.slice(22),'base64'),{limitInputPixels:4000000})
      if ((await img.metadata()).format!=='png') throw Error()
      const ink=await img.resize({width:560,height:200,fit:'inside'}).flatten({background:'#fff'}).greyscale().png().toBuffer()
      if (ink.length>24000 || (await sharp(ink).stats()).channels[0].min>160) throw Error()
      clean.push(`data:image/png;base64,${ink.toString('base64')}`)
    } else {
      if (!value || value.length>100 || /[\r\n]/.test(value) || value.startsWith('data:') || (f.type==='checkbox' && value!=='Yes')) throw Error()
      clean.push(value)
    }
  }
  // A malformed drawing or text that cannot fit the reviewed rectangle must
  // fail before the irrevocable database transition, not during archiving.
  await renderFinal({id:'validation',digest:row.digest,document:row.document,consent:row.consent,revision:1,completed:'',
    parties:[{name:row.name,role:row.role,position:1,at:'',answers:clean,fields:row.fields}]})
  return clean
}
export async function respond(session:string,input:Decision):Promise<Result<string>> {
  try {
    if (!await allowed(session)) return {error:failure}
    const parsed=decision.safeParse(input)
    if (!parsed.success) return {error:'Check all required fields.'}
    const {op,consent,digest,answers,note}=parsed.data
    let values:string[]=[]
    if (op==='accept') {
      if (!consent) return {error:'Explicit consent is required.'}
      const row=await recipient<Recipient>(session,'read')
      if (row.accepted || row.digest!==digest || !['signer','approver'].includes(row.role)) return {error:failure}
      try {values=await validateAnswers(row,answers)} catch {return {error:'Complete all fields. Shorten long entries or redraw the signature.'}}
    }
    const result=await recipient<{id:string;state:string}>(session,op,{digest,consent,answers:values,note})
    if (op==='accept') after(async()=>{await processEnvelope(result.id).catch(()=>null)})
    return {data:result.state}
  } catch {return {error:'Result not confirmed. Refresh the agreement before trying again.'}}
}