import 'server-only'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { userCanOnSite } from './site-access'

/** Verify update access before using the caller's RLS-scoped client. Table queries must also scope the row. */
export async function requireRowEdit(siteId: string, id: string) {
  const uuid = z.string().uuid()
  if (!uuid.safeParse(siteId).success || !uuid.safeParse(id).success) throw new Error('Invalid workspace or record')
  const client = await createClient()
  if (client._isDemo) throw new Error('Demo data is read-only')
  const { data: { user }, error } = await client.auth.getUser()
  if (error || !user || user.is_anonymous || !await userCanOnSite(client, siteId, 'update')) throw new Error('Update not authorized')
  return client
}