"use client"

import { useCallback } from 'react'
import { WF_LOAD_NODE_TYPES } from '@/app/components/workflows/types'
import { createClient } from '@/lib/supabase/client'
import { canonicalPublicStorageUrl } from '@/lib/supabase/public-storage-url'
import { isDemoSiteId } from '@/lib/demo-utils'
import { readDashboardBatch } from './robot-dashboard-batch'
import { useScopedRobotRows } from './use-scoped-robot-rows'

type PreviewMode = 'avatar' | 'workflow' | 'imprenta'
type Preview = { instance_id: string; avatar_path: string | null; highlight: boolean }

export function resolveRobotAvatar(path: string | null): string | null {
  if (!path) return null
  if (/^https?:\/\//i.test(path)) return canonicalPublicStorageUrl(path)
  return createClient().storage?.from('assets').getPublicUrl(path).data.publicUrl || null
}

export async function readTabPreviews(site: string, ids: string[], mode: PreviewMode, signal: AbortSignal): Promise<Preview[]> {
  const client = createClient()
  if (isDemoSiteId(site) && client._isDemo) {
    const rows = await readDashboardBatch({ p_site_id: site, p_instance_ids: ids, p_include_avatar: true, p_include_nodes: mode !== 'avatar' }, signal)
    return rows.map(row => ({ instance_id: row.instance_id, avatar_path: row.avatar_path,
      highlight: mode === 'workflow' ? (row.workflow_count ?? 0) > 1 : mode === 'imprenta' && (row.node_count ?? 0) > 1 }))
  }

  // Left embeds preserve a visible tab even when none of its children are visible.
  // Each limit is per parent. The glow needs a second matching node, never an exact count.
  const avatar = 'id,avatar:assets!assets_instance_id_fkey(file_path)'
  const projection = mode === 'avatar' ? avatar : `${avatar},markers:instance_nodes!instance_nodes_instance_id_fkey(id)`
  let query = client.from('remote_instances').select(projection).eq('site_id', site).in('id', ids)
    .eq('avatar.site_id', site).like('avatar.file_type', 'image/%')
    .order('created_at', { referencedTable: 'avatar', ascending: false })
    .order('id', { referencedTable: 'avatar', ascending: false }).limit(1, { referencedTable: 'avatar' })
  if (mode !== 'avatar') {
    query = query.eq('markers.site_id', site).limit(2, { referencedTable: 'markers' })
    query = mode === 'workflow' ? query.in('markers.type', WF_LOAD_NODE_TYPES)
      : query.not('markers.type', 'in', `(${WF_LOAD_NODE_TYPES.join(',')})`)
  }
  const { data, error } = await query.retry(false).abortSignal(signal)
  if (error || !Array.isArray(data)) throw new Error('Tab preview read failed')
  return data.map(row => {
    if (!row || typeof row.id !== 'string' || !Array.isArray(row.avatar) || row.avatar.length > 1 ||
      (row.avatar.length === 1 && typeof row.avatar[0]?.file_path !== 'string') ||
      (mode !== 'avatar' && (!Array.isArray(row.markers) || row.markers.length > 2))) throw new Error('Invalid tab preview')
    return { instance_id: row.id, avatar_path: row.avatar[0]?.file_path ?? null, highlight: mode !== 'avatar' && row.markers.length === 2 }
  })
}

export function useRobotTabPreviews(siteId: string | undefined, ids: string[], mode: PreviewMode, version: number | string = 0) {
  const read = useCallback((site: string, batch: string[], signal: AbortSignal) => readTabPreviews(site, batch, mode, signal), [mode])
  return useScopedRobotRows(siteId, ids, mode, read, version)
}