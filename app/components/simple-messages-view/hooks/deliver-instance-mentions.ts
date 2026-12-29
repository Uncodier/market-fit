import { createClient } from '@/lib/supabase/client'
import { notifyInstanceMention } from '@/lib/robots/instance-members'
import type { MentionRecipient } from '../components/member-mention-draft'

// A request ID identifies the turn, but is not the durable message UUID. An
// ambiguous or invisible row must never fall back to a nearby message by text.
export function createMentionDelivery(siteId: string, instanceId: string | undefined, requestId: string,
  recipients: MentionRecipient[], reportFailure?: (names: string[]) => void) {
  let started = false
  return async () => {
    if (!instanceId || !recipients.length || started) return
    started = true
    try {
      const { data, error } = await createClient().from('instance_logs').select('id')
        .eq('site_id', siteId).eq('instance_id', instanceId).eq('log_type', 'user_action')
        .eq('details->>request_id', requestId).maybeSingle()
      if (error || !data?.id) throw new Error('No confirmed message ID')
      const results = await Promise.allSettled(recipients.map(person =>
        notifyInstanceMention(instanceId, data.id, person.userId, person.extendAccess)))
      const failed = recipients.filter((_, i) => results[i].status === 'rejected')
      if (failed.length) reportFailure?.(failed.map(person => person.name))
    } catch {
      reportFailure?.(recipients.map(person => person.name))
    }
  }
}