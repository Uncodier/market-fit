'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { requestServerVoiceAgentResync } from '@/app/agents/server-voice-sync'

const allowed = {
  priority: z.enum(['high', 'medium', 'low']), status: z.enum(['active', 'pending', 'completed']),
  type: z.enum(['inbound', 'outbound', 'branding', 'product', 'events', 'success', 'account', 'community',
    'guerrilla', 'affiliate', 'experiential', 'programmatic', 'performance', 'publicRelations']),
}

export async function moveCampaignGroup(siteId: string, id: string, field: keyof typeof allowed, target: string, revision: string) {
  if (!Object.hasOwn(allowed, field) || !allowed[field].safeParse(target).success || !z.string().datetime({ offset: true }).safeParse(revision).success) {
    throw new Error('Invalid campaign move')
  }
  const db = await requireRowEdit(siteId, id)
  const { data, error } = await db.from('campaigns').update({ [field]: target, updated_at: new Date().toISOString() })
    .eq('id', id).eq('site_id', siteId).eq('updated_at', revision).select('id').single()
  if (error || !data) throw new Error('Campaign changed or is no longer available')
  await requestServerVoiceAgentResync(siteId)
  revalidatePath('/campaigns')
  revalidatePath(`/campaigns/${id}`)
}