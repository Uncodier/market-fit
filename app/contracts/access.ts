import 'server-only'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { denied, scopeSchema, unavailable, type Result, type Scope } from './model'

export async function authorized<T>(scope: Scope, run: (db: Awaited<ReturnType<typeof createClient>>) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    if (!scopeSchema.safeParse(scope).success || (await cookies()).has('market_fit_demo_site_id')) return { error: denied }
    const db = await createClient()
    const { data: { user }, error } = await db.auth.getUser()
    if (error || !user || user.id !== scope.actor || user.is_anonymous) return { error: denied }
    const access = await db.rpc('sales_contract_access', { p_site: scope.site })
    if (access.error) return { error: unavailable }
    if (access.data !== true) return { error: denied }
    return await run(db)
  } catch { return { error: unavailable } }
}