"use client"

import { useCallback } from 'react'
import { readDashboardBatch } from './robot-dashboard-batch'
import { useScopedRobotRows } from './use-scoped-robot-rows'

type Options = { avatar?: boolean; nodes?: boolean; counts?: boolean; recentAssets?: boolean; messages?: boolean }

export function useRobotDashboardRows(siteId: string | undefined, ids: string[], options: Options, version: number | string = 0) {
  const { avatar = false, nodes = false, counts = false, recentAssets = false, messages = false } = options
  const read = useCallback((site: string, batch: string[], signal: AbortSignal) => readDashboardBatch({
    p_site_id: site, p_instance_ids: batch, p_include_avatar: avatar, p_include_nodes: nodes,
    p_include_counts: counts, p_include_recent_assets: recentAssets, p_include_messages: messages,
  }, signal), [avatar, nodes, counts, recentAssets, messages])
  const flags = [avatar, nodes, counts, recentAssets, messages]
  return useScopedRobotRows(siteId, ids, flags.some(Boolean) ? JSON.stringify(flags) : '', read, version)
}