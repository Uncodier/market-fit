import type {Metadata} from 'next'
import {ClockCard} from '../clock-presentation'
import {SlipList} from './slip-list'
import {z} from 'zod'
import {createClient} from '@/lib/supabase/server'
import {uuid,date} from '@/lib/payroll/contracts'
import {ClockLogin} from '../clock-login'
export const dynamic='force-dynamic'
export const metadata:Metadata={title:'My internal payslips',robots:{index:false,follow:false},referrer:'no-referrer'}
export default async function PersonalSlips({searchParams}:{searchParams:Promise<{page?:string|string[]}>}){
  const db=await createClient(true),auth=await db.auth.getUser(),raw=(await searchParams).page
  const n=typeof raw==='string'&&/^\d{1,4}$/.test(raw)?Math.max(1,Math.min(2000,Number(raw))):1
  if(auth.error||!auth.data.user||auth.data.user.is_anonymous)return <ClockCard titleKey="slipsTitle"><ClockLogin/></ClockCard>
  const {data,error}=await db.rpc('payroll_my_slips',{p_offset:(n-1)*50}),rows=z.array(z.object({id:uuid,period:date,periodEnd:date,employer:z.string()})).safeParse(data)
  return <SlipList page={n} rows={!error && rows.success ? rows.data : null} />
}
