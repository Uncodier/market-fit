import 'server-only'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'
import type { VerifiedSite } from '@/lib/canvas/api/server'
import type { ScreenProof, ScreenRef } from '@/lib/canvas/screen-outcome'
import { checkInstanceParent } from '@/lib/robots/inherited-instance-access.server'

export type CardRow = { id: string; instance_id: string; site_id: string; status: string; type: string; updated_at: string;
  prompt: { text?: string }; settings: Record<string, unknown>; result: Record<string, unknown> }

export async function visibleCard(access: VerifiedSite, ref: ScreenRef): Promise<CardRow | null> {
  const { data, error } = await access.db.from('instance_nodes').select('id,site_id,instance_id,type,settings,prompt,status,result,updated_at')
    .eq('id', ref.instance_node_id!).eq('instance_id', ref.instance_id!).eq('site_id', access.siteId).maybeSingle()
  return !error && data?.id === ref.instance_node_id && data?.instance_id === ref.instance_id && data?.site_id === access.siteId ? data : null
}

/** Status has no client-selected resource. Verify the common boundary before forwarding,
 * then authorize the durable original host/resource returned by the verified API. */
export async function allowedHost(access: VerifiedSite, instanceId?: string, proof?: ScreenProof, assets: string[] = []) {
  const { db, userId, siteId } = access
  const { data, error } = await db.rpc('read_workspace_screen_scope', { p_site_id: siteId })
  const scope = parseWorkspaceScreenScope(data, userId, siteId)
  if (error || scope.status !== 'ready' || scope.locationRestricted) return false
  const screens = ['aiWorkspace', 'robots', ...(proof ? [proof.screen_key] : []),
    ...(proof?.resource.kind === 'canvas' ? ['canvases'] : []), ...(assets.length ? ['assets'] : [])]
  if (!['owner','admin'].includes(scope.role ?? '') && screens.some(key => scope.blockedScreens.includes(key))) return false
  if (proof?.screen_key === 'assets') {
    const flags = await db.rpc('read_screen_assistant_features', { p_site_id: siteId })
    if (flags.error || flags.data?.assistant !== true) return false
  } else if (proof && !scope.canvas?.assistant) return false
  return !instanceId || checkInstanceParent(db, instanceId, siteId)
}

export async function visibleAssets(access: VerifiedSite, ids: string[]) {
  if (!ids.length) return true
  const { data, error } = await access.db.from('assets').select('id').eq('site_id', access.siteId).in('id', ids)
  return !error && !!data && ids.every(id => data.some(row => row.id === id))
}

export async function visibleRevision(access: VerifiedSite, id: string, version: number) {
  const { data, error } = await access.db.from('canvas_versions').select('canvas_id,version').eq('site_id', access.siteId)
    .eq('canvas_id', id).eq('version', version).maybeSingle()
  if (error || data?.canvas_id !== id || data.version !== version) return false
  const current = await access.db.from('canvases').select('id').eq('id', id).eq('site_id', access.siteId).is('archived_at', null).maybeSingle()
  return !current.error && current.data?.id === id
}