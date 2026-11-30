import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'

const memberRow = z.object({
  user_id: z.string().uuid(), display_name: z.string().min(1),
  has_access: z.boolean(), explicit_access: z.boolean(), can_manage: z.boolean(),
})

export interface InstanceMember {
  userId: string
  name: string
  hasAccess: boolean
  explicitAccess: boolean
  canManage: boolean
}

// All three RPCs derive the actor from the session and the site from the instance.
export async function listInstanceMembers(instanceId: string): Promise<InstanceMember[]> {
  const { data, error } = await createClient().rpc('list_instance_access_members', { p_instance_id: instanceId })
  const rows = memberRow.array().safeParse(data)
  if (error || !rows.success) throw new Error('Could not load instance members.')
  return rows.data.map(row => ({ userId: row.user_id, name: row.display_name, hasAccess: row.has_access,
    explicitAccess: row.explicit_access, canManage: row.can_manage }))
}

export async function setInstanceMemberAccess(instanceId: string, userId: string, allowed: boolean): Promise<void> {
  const { error } = await createClient().rpc('set_instance_member_access', {
    p_instance_id: instanceId, p_user_id: userId, p_granted: allowed,
  })
  if (error) throw new Error('Could not change instance access. Check your permissions and try again.')
}

export async function notifyInstanceMention(instanceId: string, logId: string, userId: string, extendAccess: boolean): Promise<void> {
  const { error } = await createClient().rpc('notify_instance_mention', {
    p_instance_id: instanceId, p_log_id: logId, p_user_id: userId, p_extend_access: extendAccess,
  })
  if (error) throw new Error('Could not deliver the mention. Check the member’s instance access.')
}