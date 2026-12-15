import { createClient } from '@/lib/supabase/server'
import { uuid } from '@/lib/payroll/contracts'
import { personalPayslip } from '@/lib/payroll/pdf'
export const dynamic='force-dynamic'
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const parsed=uuid.safeParse((await params).id)
  const unavailable=()=>new Response('Payslip unavailable',{status:404,headers})
  if(!parsed.success)return unavailable()
  const db=await createClient(true),auth=await db.auth.getUser()
  if(auth.error||!auth.data.user||auth.data.user.is_anonymous)return unavailable()
  const {data,error}=await db.rpc('payroll_my_slip',{p_id:parsed.data})
  if(error||!data)return unavailable()
  return new Response((await personalPayslip(data)).buffer,{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="payslip-${parsed.data}.pdf"`}})
}
