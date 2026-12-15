import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'

const reply=(body:object,status:number)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(request:Request) {
  const secret=process.env.ATTENDANCE_PAYROLL_WORKER_SECRET
  if(!secret || secret.length<32)return reply({error:'Payroll cutoff worker not configured'},503)
  const supplied=Buffer.from(request.headers.get('authorization')??''),expected=Buffer.from(`Bearer ${secret}`)
  if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected))return reply({error:'Unauthorized'},401)
  if(request.body!==null || new URL(request.url).search)return reply({error:'This worker accepts no parameters'},400)
  try {
    // A dedicated server credential authorizes just this fixed, DB-scoped draft operation.
    const db=await createServiceClient(true,{access:'system'}),r=await db.rpc('payroll_process_cutoffs')
    const data=z.object({processed:z.number().int().min(0).max(10),failed:z.number().int().min(0).max(10)}).strict().safeParse(r.data)
    return !r.error && data.success ? reply(data.data,data.data.failed?503:200) : reply({error:'Cutoff processing unavailable'},503)
  } catch {return reply({error:'Cutoff processing unavailable'},503)}
}