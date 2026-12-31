import useSWR from "swr"
import { useEffect, useCallback } from "react"
import { createClient } from "@/lib/supabase/client"
import { hintRobotRead } from "@/lib/supabase/robot-read"
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import { subscribeRequirementStatusRealtime, subscribeRequirementExecutionRealtime } from "./subscribeRequirementStatusRealtime"
import { currentRequirementPresentation } from "../requirement-execution-state"

const REQUIREMENT_STATUS_FIELDS = [
  "id",
  "site_id",
  "instance_id",
  "asset_id",
  "requirement_id",
  "repo_url",
  "stage",
  "message",
  "created_at",
  "preview_url",
  "source_code",
  "cycle",
  "endpoint_url",
  "updated_at",
  "snapshot_id",
  "active_sandbox_id",
  "requirements(id, title)",
].join(", ")

export const STATUS_PAGE_SIZE = 100
const PREVIEW_FIELDS = 'id,site_id,instance_id,requirement_id,created_at,updated_at,preview_url,source_code,repo_url'

// Only the most recent status drives execution and the composer. Older rows are
// needed for preview/source fallbacks and the complete set of tenant references.
export async function readStatusPages(id: string, siteId: string) {
  const supabase = createClient()
  const page = async (before?: { id: string; created_at: string }) => {
    let query = supabase.from('requirement_status')
      .select(before ? PREVIEW_FIELDS : REQUIREMENT_STATUS_FIELDS).eq('instance_id', id).eq('site_id', siteId)
    hintRobotRead(query, id)
    if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`)
    const { data, error } = await query.order('created_at', { ascending: false })
      .order('id', { ascending: false }).limit(STATUS_PAGE_SIZE)
    if (error || !Array.isArray(data)) throw new Error('Could not load requirement statuses.')
    return data
  }
  let rows = await page()
  const statuses = rows.slice()
  const seen = new Set(rows.map(row => row.id))
  while (rows.length === STATUS_PAGE_SIZE) {
    const cursor = rows[rows.length - 1]
    rows = await page(cursor)
    for (const row of rows) {
      if (seen.has(row.id)) throw new Error('Requirement status cursor did not advance.')
      seen.add(row.id)
      statuses.push(row)
    }
  }
  return statuses.reverse()
}

export const useRequirementStatus = (activeRobotInstance?: { id?: string; site_id?: string } | null) => {
  const scope = useRobotDashboardScope()
  const instanceId = scope && (!activeRobotInstance?.site_id || activeRobotInstance.site_id === scope.siteId)
    ? activeRobotInstance?.id : undefined

  const { data: requirementStatuses, mutate, isLoading, isValidating } = useSWR(
    instanceId && scope ? ['robots_requirement_status', instanceId, scope.siteId, scope.actorId, scope.revision] as const : null,
    async ([, id, site]) => {
      const supabase = createClient()
      const statuses = await readStatusPages(id, site)
      const latestWithRequirement = [...statuses]
        .reverse()
        .find((status) => status.requirement_id)
      if (!latestWithRequirement?.requirement_id) return statuses

      const { data: requirement, error: requirementError } = await supabase
        .from("requirements")
        .select("id, title, backlog, status, execution_hold:metadata->execution_hold, execution_generation:metadata->requirement_execution_generation")
        .eq("id", latestWithRequirement.requirement_id)
        .eq('site_id', site)
        .maybeSingle()

      if (requirementError) {
        console.warn("Failed to load the latest requirement backlog", requirementError)
        return statuses
      }

      return statuses.map((status: typeof latestWithRequirement) =>
        status.id === latestWithRequirement.id
          ? { ...status, ...(requirement ? currentRequirementPresentation(status, requirement) : {}), requirements: requirement }
          : status
      )
    },
    { keepPreviousData: false, revalidateOnFocus: false, shouldRetryOnError: false }
  )

  useEffect(() => {
    if (!instanceId) return
    return subscribeRequirementStatusRealtime(instanceId, mutate)
  }, [instanceId, mutate])

  const requirementId = requirementStatuses?.at(-1)?.requirement_id
  useEffect(() => {
    if (!instanceId || !requirementId) return
    return subscribeRequirementExecutionRealtime(instanceId, requirementId, mutate)
  }, [instanceId, requirementId, mutate])

  const loadStatuses = useCallback(() => {
    if (instanceId) {
      mutate()
    }
  }, [instanceId, mutate])

  return {
    requirementStatuses: requirementStatuses || [],
    loadStatuses,
    isLoading,
    isValidating
  }
}
