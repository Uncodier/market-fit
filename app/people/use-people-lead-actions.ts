import { toast } from "sonner"
import { getSegments } from "@/app/segments/actions"
import type { createFinderQuery } from "./finder-api"
import type { PeoplePageState } from "./use-people-page-state"
import type { PeopleFilters } from "./use-people-filters"

type Dependencies = Pick<PeoplePageState & PeopleFilters, "currentSite" | "currentPage" | "totalResults" | "setAddingToLeads" | "setIsSegmentModalOpen" | "showBillingLimitFromError" | "setSegmentsLoading" | "availableSegments" | "setAvailableSegments" | "selectedSegmentId" | "icpName" | "setIcpName" | "setSelectedPersonIds" | "buildFinderPayload">

export function usePeopleLeadActions(dependencies: Dependencies & { createQuery: typeof createFinderQuery }) {
  const {
    createQuery,
    currentSite,
    currentPage,
    totalResults,
    setAddingToLeads,
    setIsSegmentModalOpen,
    showBillingLimitFromError,
    setSegmentsLoading,
    availableSegments,
    setAvailableSegments,
    selectedSegmentId,
    icpName,
    setIcpName,
    setSelectedPersonIds,
    buildFinderPayload,
  } = dependencies
  // Open modal and fetch segments
  const handleAddToLeads = async () => {
    setIsSegmentModalOpen(true)
    if (!currentSite?.id) return
    // Load only once per open if empty
    if (availableSegments.length > 0) return
    try {
      setSegmentsLoading(true)
      const res = await getSegments(currentSite.id)
      if (res?.segments) {
        setAvailableSegments(res.segments.map(s => ({ id: s.id, name: s.name })))
      }
    } catch (e) {
      console.error('[People] Load segments error:', e)
    } finally {
      setSegmentsLoading(false)
    }
  }

  // Confirm add to leads with selected segment
  const handleConfirmAddToLeads = async () => {
    if (!currentSite?.id) {
      toast.error('Site ID is required')
      return
    }
    try {
      setAddingToLeads(true)
      const payload = { ...buildFinderPayload(currentPage), site_id: currentSite.id, total_targets: totalResults,
        ...(selectedSegmentId && selectedSegmentId !== 'none' ? { segment_id: selectedSegmentId } : {}),
        ...(icpName.trim() ? { name: icpName.trim() } : {}) }
      const res = await createQuery(payload)
      if (!res.success) {
        throw new Error(res.error?.message || 'Failed to create query')
      }
      toast.success('List saved. Check Saved lists for enrichment status.')
      setIsSegmentModalOpen(false)
      setIcpName("")
    } catch (e) {
      console.error('[People] Add to leads error:', e)
      if (!showBillingLimitFromError(e)) {
        toast.error(e instanceof Error ? e.message : 'Failed to add leads')
      }
    } finally {
      setAddingToLeads(false)
    }
  }
  const togglePersonSelection = (personId: string) => {
    setSelectedPersonIds(prev => {
      if (prev.includes(personId)) {
        return prev.filter(id => id !== personId)
      } else {
        return [...prev, personId]
      }
    })
  }

  return { handleAddToLeads, handleConfirmAddToLeads, togglePersonSelection }
}