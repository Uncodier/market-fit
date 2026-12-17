"use client"

import { useEffect, useState } from "react"
import type { KeyedMutator } from "swr"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
import { normalizeOrigin } from "../list-helpers"
import { isLeadSegmentId } from "../segment-scope"
import type { Lead } from "../types"
import type { ViewType } from "@/app/components/view-selector"
import type { LeadsData } from "./use-leads-data"

const statuses = ['new', 'contacted', 'qualified', 'cold', 'converted', 'lost', 'not_qualified'] as const

async function readStatusCounts(siteId: string, segmentId: string | undefined, signal: AbortSignal) {
  const supabase = createClient()
  const counts: Record<string, number> = {}
  for (const status of statuses) {
    if (signal.aborted) return
    const query = supabase.from('leads').select('*', { count: 'exact', head: true })
      .eq('site_id', siteId).eq('status', status)
    const { count, error } = await (segmentId === undefined ? query : query.eq('segment_id', segmentId))
    if (error) console.error(`Error fetching count for ${status}:`, error)
    counts[status] = error ? 0 : count || 0
  }
  return counts
}

export function useLeadsKanban(currentSite: { id: string } | null, viewType: ViewType, loading: boolean, mutateLeads: KeyedMutator<LeadsData>, segmentId?: string, nativeGrouping = true) {
  const siteId = currentSite?.id
  // Kanban pagination state for leads
  const [kanbanPagination, setKanbanPagination] = useState<Record<string, { page: number; hasMore: boolean; isLoading: boolean }>>({
    new: { page: 1, hasMore: true, isLoading: false },
    contacted: { page: 1, hasMore: true, isLoading: false },
    qualified: { page: 1, hasMore: true, isLoading: false },
    cold: { page: 1, hasMore: true, isLoading: false },
    converted: { page: 1, hasMore: true, isLoading: false },
    lost: { page: 1, hasMore: true, isLoading: false },
    not_qualified: { page: 1, hasMore: true, isLoading: false }
  })

  // Total counts for each status from the database
  const [totalCounts, setTotalCounts] = useState<Record<string, number>>({
    new: 0,
    contacted: 0,
    qualified: 0,
    cold: 0,
    converted: 0,
    lost: 0,
    not_qualified: 0
  })

  useEffect(() => {
    if (!nativeGrouping || viewType !== 'kanban' || loading || !siteId || (segmentId !== undefined && !isLeadSegmentId(segmentId))) return
    const controller = new AbortController()
    void readStatusCounts(siteId, segmentId, controller.signal).then(counts => {
      if (!counts || controller.signal.aborted) return
      setTotalCounts(counts)
      setKanbanPagination(Object.fromEntries(statuses.map(status => [status, { page: 1, hasMore: counts[status] > 50, isLoading: false }])))
    }).catch(error => console.error("Error loading total counts:", error))
    return () => controller.abort()
  }, [nativeGrouping, viewType, loading, siteId, segmentId])

  // Handle load more for kanban columns
  const handleLoadMoreKanban = async (status: string) => {
    const currentPagination = kanbanPagination[status]
    if (!nativeGrouping || viewType !== 'kanban' || !currentPagination || currentPagination.isLoading || !currentPagination.hasMore) return

    if (!currentSite || (segmentId !== undefined && !isLeadSegmentId(segmentId))) return

    // Set loading state
    setKanbanPagination(prev => ({
      ...prev,
      [status]: { ...prev[status], isLoading: true }
    }))

    try {
      const supabase = createClient()
      const itemsPerPage = 50
      const offset = currentPagination.page * itemsPerPage

      // Fetch more leads for this specific status
      const query = supabase
        .from('leads')
        .select(`
          id,
          name,
          email,
          personal_email,
          phone,
          company,
          company_id,
          position,
          segment_id,
          campaign_id,
          status,
          notes,
          origin,
          created_at,
          updated_at,
          last_contact,
          site_id,
          user_id,
          birthday,
          language,
          social_networks,
          address,
          attribution,
          assignee_id,
          companies(name)
        `)
        .eq('site_id', currentSite.id)
        .eq('status', status)
      if (segmentId !== undefined) query.eq('segment_id', segmentId)

      const { data: moreLeads, error } = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + itemsPerPage - 1)

      if (error) throw error

      // Normalize new leads
      const normalizedMoreLeads = (moreLeads as Lead[]).map(lead => ({
        ...lead,
        raw_origin: lead.origin,
        origin: normalizeOrigin(lead.origin),
        personal_email: lead.personal_email || null
      }))

      // Add new leads to the existing leads array
      mutateLeads(currentData => {
        if (!currentData) return currentData
        const existingLeadIds = new Set(currentData.leads.map((l: Lead) => l.id))
        const newLeads = normalizedMoreLeads.filter(l => !existingLeadIds.has(l.id))
        return {
          ...currentData,
          leads: [...currentData.leads, ...newLeads]
        }
      }, { revalidate: false })

      // Update pagination state
      setKanbanPagination(prev => ({
        ...prev,
        [status]: { 
          ...prev[status], 
          page: prev[status].page + 1,
          isLoading: false,
          hasMore: moreLeads.length === itemsPerPage
        }
      }))

    } catch (error) {
      console.error('Error loading more leads:', error)
      toast.error("Failed to load more leads")
      setKanbanPagination(prev => ({
        ...prev,
        [status]: { ...prev[status], isLoading: false }
      }))
    }
  }

  return { kanbanPagination, totalCounts, handleLoadMoreKanban }
}
