import { createClient } from '@/lib/supabase/client'
import { withTimeout } from '@/app/services/request-timeout'
import type { PendingTurn } from './pending-turn-storage'

type Address = Pick<PendingTurn, 'actor' | 'siteId' | 'requestId' | 'instanceId'>

/** The view that sent the request supplies the filters, never the receipt being verified. */
export async function readOriginalAction(turn: Address, signal: AbortSignal, authenticated = false, expectedActionId?: string) {
  if ((!turn.actor && !turn.instanceId) || (authenticated && !turn.actor)) return null
  let query = createClient().from('instance_logs').select('id,instance_id,status:details->>status')
    .eq('site_id', turn.siteId).eq('log_type', 'user_action').eq('trusted_user_action', true)
    .eq('details->>prompt_source', 'assistant_route').eq('details->>request_id', turn.requestId)
  if (turn.instanceId) query = query.eq('instance_id', turn.instanceId)
  if (turn.actor) query = query.eq('user_id', turn.actor)
  if (expectedActionId) query = query.eq('id', expectedActionId)
  const { data, error } = await query.abortSignal(signal).maybeSingle()
  if (error || !data || signal.aborted || (expectedActionId && data.id !== expectedActionId)) return null
  if (authenticated) {
    // Site members may see each other's rows. Do not publish even a visible
    // row into a view whose authenticated session changed during the read.
    const auth = await createClient().auth.getSession()
    if (auth.error || auth.data.session?.user?.id !== turn.actor || signal.aborted) return null
  }
  return data
}

export async function verifyPausedReplay(turn: Address, receipt: { instance_id: string; user_log_id: string }) {
  // On a first send there is no active instance to compare with. Require one
  // unambiguous RLS-visible original action before attaching a navigation target.
  if (!turn.actor) return false
  const controller = new AbortController()
  try {
    const row = await withTimeout(readOriginalAction(turn, controller.signal, true), 3_000, 'Turn verification timed out.')
    return row?.status === 'paused' && row.id === receipt.user_log_id && row.instance_id === receipt.instance_id
  } catch { return false } finally { controller.abort() }
}
