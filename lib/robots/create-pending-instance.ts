import { v4 as uuidv4 } from 'uuid'
import { createClient } from '@/lib/supabase/client'

/** Explicit caller-scoped creation. The instance, owner and access rules are enforced by RLS. */
export async function createPendingInstance(siteId: string, canInsert: () => boolean, expectedActorId?: string) {
  if (!canInsert()) return null
  try {
    const db = createClient()
    const { data: { user }, error: authError } = await db.auth.getUser()
    if (authError || !user || (expectedActorId && user.id !== expectedActorId) || !canInsert()) return null
    const { data, error } = await db.from('remote_instances').insert([{
      id: uuidv4(), site_id: siteId, user_id: user.id, created_by: user.id,
      name: 'Assistant Session', status: 'pending', instance_type: 'ubuntu',
    }]).select().single()
    return !error && data?.id ? data : null
  } catch {
    return null
  }
}