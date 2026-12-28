'use server'

import {cookies} from 'next/headers'
import {z} from 'zod'
import {createClient} from '@/lib/supabase/server'

export type BuyerCopy={id:string;title:string;revision:number;completed_at:string;pdf:string|null}
export async function copies(actor:string,offset:number,id:string|null):Promise<BuyerCopy[]|null> {
  const uuid=z.string().uuid()
  if (!uuid.safeParse(actor).success || !uuid.nullable().safeParse(id).success || !Number.isInteger(offset) ||
      offset<0 || offset>10000 || (await cookies()).has('market_fit_demo_site_id')) return null
  const db=await createClient()
  const {data:{user},error}=await db.auth.getUser()
  if (error || !user || user.id!==actor || user.is_anonymous || !user.email_confirmed_at) return null
  const result=await db.rpc('contract_buyer_copies',{p_id:id,p_offset:offset})
  return !result.error && Array.isArray(result.data) ? result.data : null
}