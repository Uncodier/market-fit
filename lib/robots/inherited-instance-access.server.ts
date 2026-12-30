import 'server-only'
import type { createClient } from '@/lib/supabase/server'

type MemberClient = Awaited<ReturnType<typeof createClient>>
type Instance = { site_id: string; user_id: string | null; created_by: string | null }

// Read grants don't authorize execution. Use only attribution read from the
// parent with the member's RLS-scoped client, never fields from a request body.
export async function hasInheritedInstanceAccess(client: MemberClient, parent: Instance) {
  const { data, error } = await client.rpc('instance_row_access', {
    p_site: parent.site_id, p_user: parent.user_id, p_created: parent.created_by,
  })
  return !error && data === true
}

export async function checkInstanceParent(client: MemberClient, instanceId: string, siteId: string, requiredOwner?: string) {
  const { data, error } = await client.from('remote_instances').select('site_id, user_id, created_by')
    .eq('id', instanceId).eq('site_id', siteId).maybeSingle()
  return !error && !!data && (requiredOwner === undefined || data.user_id === requiredOwner) && await hasInheritedInstanceAccess(client, data)
}