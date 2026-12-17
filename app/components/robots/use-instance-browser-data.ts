"use client"

import { useMemo } from "react"
import type { RobotDashboardSummary } from "@/lib/types/database-robot-dashboard.types"
import { getInstancePreview, type InstanceStats, type RobotInstance } from "./instance-browser-model"
import { useRobotDashboardRows } from "./use-robot-dashboard-rows"
import { resolveRobotAvatar } from "./use-robot-tab-previews"

function readStats(row: RobotDashboardSummary): InstanceStats {
  return {
    nodes: row.node_count ?? undefined, workflows: row.workflow_count ?? undefined,
    assets: row.asset_count ?? undefined, requirements: row.requirement_count ?? undefined,
  }
}

/** Tab badges classify the entire non-archived list, independently of the page or search. */
export function useInstanceBrowserStats(siteId: string | undefined, instances: RobotInstance[], version?: number) {
  const ids = useMemo(() => instances.filter(instance => !instance.is_archived).map(instance => instance.id), [instances])
  const { rows, isLoading, error, retry } = useRobotDashboardRows(siteId, ids, { nodes: true, counts: true }, version)
  const stats = useMemo(() => {
    return Object.fromEntries(Object.values(rows).map(row => [row.instance_id, readStats(row)]))
  }, [rows])
  return { stats, isLoading, error, retry }
}

/** Only the displayed rows need avatars and message text; no table cell uses recent files. */
export function useInstanceBrowserPage(siteId: string | undefined, pageIds: string[], archived: boolean, version?: number) {
  const { rows, isLoading, error, retry } = useRobotDashboardRows(siteId, pageIds, {
    avatar: true, messages: true, nodes: archived, counts: archived,
  }, version)
  const details = useMemo(() => Object.fromEntries(Object.values(rows).map(row => [row.instance_id, {
    avatarUrl: resolveRobotAvatar(row.avatar_path),
    preview: getInstancePreview(row.user_message, row.agent_message),
    stats: archived ? readStats(row) : undefined,
  }])), [rows, archived])
  return { details, isLoading, error, retry }
}
