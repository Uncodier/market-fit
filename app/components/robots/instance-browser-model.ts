import type { RobotDashboardMessage } from "@/lib/types/database-robot-dashboard.types"

export type InstanceFilterTab = "all" | "nodes" | "workflows" | "files" | "requirements" | "archived"
export type InstanceSortBy = "newest" | "oldest" | "name_asc" | "name_desc" | "status"

export interface RobotInstance {
  id: string
  name?: string
  status?: string
  is_archived?: boolean
  requirement_title?: string
  created_at?: string
  updated_at?: string
}

export interface InstanceAssetPreview {
  id: string
  file_path?: string
  name?: string
  file_name?: string
  file_type?: string
}

export interface InstanceStats {
  nodes?: number
  workflows?: number
  assets?: number
  requirements?: number
}

const ACTIVE_STATUSES = ["running", "active", "starting", "pending", "initializing"]

export function getInstanceDisplayName(instance: RobotInstance) {
  return instance.requirement_title || instance.name || `mk-${instance.id.slice(-4)}`
}

export function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

export function getInstanceStatusKey(status?: string) {
  if (["running", "active"].includes(status || "")) return "active"
  if (status === "paused") return "paused"
  if (["starting", "pending", "initializing"].includes(status || "")) return "pending"
  if (["failed", "error"].includes(status || "")) return "failed"
  if (["stopped", "completed", "done"].includes(status || "")) return "completed"
  return status || "inactive"
}

export function getInstanceStatusLabel(status?: string) {
  const key = getInstanceStatusKey(status)
  if (key === "active") return "Running"
  if (key === "paused") return "Paused"
  if (key === "pending") return "Starting"
  if (key === "failed") return "Failed"
  if (key === "completed") return "Stopped"
  if (key === "inactive") return "Inactive"
  return key.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase())
}

function formatLogMessage(log: RobotDashboardMessage | null) {
  if (!log) return ""

  let message = log.message || ""
  if (log.attachment_count > 0) {
    const attachmentName = log.attachment_name ? `: ${log.attachment_name}` : ""
    const attachmentText =
      log.attachment_count > 1 ? `[${log.attachment_count} attachments]` : `[Attachment${attachmentName}]`
    message = message ? `${message} ${attachmentText}` : attachmentText
  }

  return message
}

export function getInstancePreview(userMessage: RobotDashboardMessage | null, agentMessage: RobotDashboardMessage | null) {
  return formatLogMessage(userMessage) || formatLogMessage(agentMessage)
}

const classifiedTabs = ["nodes", "workflows", "files", "requirements"] as const
type ClassifiedTab = typeof classifiedTabs[number]

function classify(stats: InstanceStats | undefined, tab: ClassifiedTab) {
  const value = stats?.[tab === "files" ? "assets" : tab]
  return value === undefined ? undefined : value > (tab === "nodes" || tab === "workflows" ? 1 : 0)
}

export function instanceMatchesTab(stats: InstanceStats | undefined, tab: InstanceFilterTab) {
  // Unknown is not evidence that an instance is empty; keep its base row available.
  return tab === "all" || tab === "archived" || classify(stats, tab) !== false
}

function instanceTimestamp(instance: RobotInstance) {
  return new Date(instance.updated_at || instance.created_at || 0).getTime()
}

export function filterAndSortInstances(
  instances: RobotInstance[],
  searchQuery: string,
  tab: InstanceFilterTab,
  sortBy: InstanceSortBy,
  statsById: Record<string, InstanceStats>
) {
  const query = normalizeSearch(searchQuery.trim())

  const filtered = instances.filter((instance) => {
    if (tab === "archived") {
      if (!instance.is_archived) return false
    } else if (instance.is_archived) {
      return false
    }

    if (!instanceMatchesTab(statsById[instance.id], tab)) return false
    if (!query) return true
    const name = normalizeSearch(getInstanceDisplayName(instance))
    return name.includes(query) || instance.id.toLowerCase().includes(query)
  })

  return [...filtered].sort((a, b) => {
    if (sortBy === "name_asc") return getInstanceDisplayName(a).localeCompare(getInstanceDisplayName(b))
    if (sortBy === "name_desc") return getInstanceDisplayName(b).localeCompare(getInstanceDisplayName(a))
    if (sortBy === "status") {
      const aActive = ACTIVE_STATUSES.includes(a.status || "") ? 1 : 0
      const bActive = ACTIVE_STATUSES.includes(b.status || "") ? 1 : 0
      if (aActive !== bActive) return bActive - aActive
    }

    const aTime = instanceTimestamp(a)
    const bTime = instanceTimestamp(b)
    return sortBy === "oldest" ? aTime - bTime : bTime - aTime
  })
}

export function countInstancesByTab(
  instances: RobotInstance[],
  statsById: Record<string, InstanceStats>
) {
  const activeInstances = instances.filter((instance) => !instance.is_archived)
  const counts: Record<InstanceFilterTab, number | undefined> = {
    all: activeInstances.length,
    nodes: 0,
    workflows: 0,
    files: 0,
    requirements: 0,
    archived: instances.length - activeInstances.length,
  }

  activeInstances.forEach((instance) => {
    const stats = statsById[instance.id]
    for (const tab of classifiedTabs) {
      const match = classify(stats, tab)
      const count = counts[tab]
      counts[tab] = count === undefined || match === undefined ? undefined : count + Number(match)
    }
  })

  return counts
}
