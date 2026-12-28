import { z } from 'zod'

export const consent = 'I reviewed this exact document and agree to use electronic signatures for this agreement.'
export const token = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/)
export const fieldTypes = ['signature','initials','date','name','company','title','text','checkbox'] as const
export const field = z.object({ type:z.enum(fieldTypes), page:z.number().int().min(1).max(100),
  x:z.number().min(0).max(100), y:z.number().min(0).max(100), width:z.number().min(8).max(95), height:z.number().min(2).max(25),
}).strict().refine(f=>f.x+f.width<=100 && f.y+f.height<=100,'Place the entire field inside the page.')
export const role=z.enum(['signer','approver','viewer','copy'])
const party = z.object({name:z.string().trim().min(1).max(120),email:z.string().trim().email().max(254).toLowerCase(),
  role,fields:z.array(field).max(12),
}).strict().refine(p=>p.role==='signer' ? p.fields.some(f=>f.type==='signature') : !p.fields.length,
  'Each signer needs a signature. Only signers can own fields.')
export const planSchema = z.object({mode:z.enum(['none','quote','subscription']),payer:z.number().int().min(1).max(12).nullable(),
  months:z.number().int().min(1).max(120), deposit:z.number().int().min(1).max(100), net:z.number().int().min(0).max(180),
}).strict()
export const defaultPlan: Plan = {mode:'none',payer:null,months:6,deposit:100,net:0}
export const prepare = z.object({id:z.string().uuid(),revision:z.number().int().positive(),ordered:z.boolean(),days:z.number().int().min(1).max(90),
  parties:z.array(party).min(1).max(12),plan:planSchema,original:z.string().min(100).max(2_140_000).nullable(),
}).strict().refine(v=>new Set(v.parties.map(p=>p.email)).size===v.parties.length && v.parties.some(p=>p.role==='signer'),
  'Use distinct email addresses and include a signer.').refine(v=>!v.plan.payer || (v.plan.mode!=='none' && v.parties[v.plan.payer-1]?.role==='signer'),
  'Choose a signer to receive the payment request.').refine(v=>v.parties.reduce((count,p)=>count+p.fields.filter(f=>f.type==='signature').length,0)<=16,
  'Use at most 16 signatures per agreement.')
export const decision = z.object({digest:z.string().regex(/^[0-9a-f]{64}$/),op:z.enum(['accept','declined','changes']),
  consent:z.boolean(),answers:z.array(z.string().max(150000)).max(12), note:z.string().trim().max(500),
}).strict()
export type Decision = z.infer<typeof decision>
export type Plan = z.infer<typeof planSchema>
export type Field = z.infer<typeof field>
export type Party = z.infer<typeof party>
export type Preparation = z.infer<typeof prepare>
export type Envelope = {
  id:string; state:'sent'|'waiting'|'signed'|'declined'|'voided'|'expired'|'changes'; digest:string; revision:number; expires:string; completed:string|null
  final:boolean; original:boolean; activation:string; plan:Plan
  parties:Array<Pick<Party,'name'|'role'|'email'> & {position:number; accepted:string|null; eligible:boolean; delivery:string|null}>
  events:Array<{at:string;event:string;party:number|null;note:string|null}>
}
export type Recipient = Pick<Party,'name'|'role'|'fields'> & {title:string;state:Envelope['state'];consent:string;digest:string;
  document:string;final:boolean;accepted:boolean;payer:boolean;expires:string}
export type Invoice = {id:string;amount:number;due:number;currency:string;status:string;subscription:string|null;link?:string}
type Contact = {
  id:string; name:string; email:string|null; phone:string|null; status:string|null
  company?:{id:string;name:string}|null
}
export type Directory = {
  envelope:Envelope|null
  employees:Array<{
    position:number; id:string; display_name:string; department:string|null; job_title:string|null
    employee_number:string|null; employment_active:boolean; branch_name:string|null; manager_name:string|null
  }>
  leads:Array<Contact & {personal_email?:string|null;position?:string|null}>
  suppliers:Array<Contact & {contact:string;role:string;primary:boolean}>
}
export function initialParties(names:string[]):Party[] {
  return names.map((name,index)=>({name,email:'',role:'signer',fields:[{type:'signature',page:1+Math.floor(index/6),x:10,y:12+(index%6)*14,width:55,height:8}]}))
}
export function decodeFile(encoded:string) {
  return Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
}
export function download(encoded:string,label:string) {
  const a=document.createElement('a')
  const url=URL.createObjectURL(new Blob([decodeFile(encoded)],{type:'application/pdf'}))
  a.download=`agreement-${label}.pdf`; a.href=url
  try { a.click() } finally { setTimeout(()=>URL.revokeObjectURL(url),60000) }
}