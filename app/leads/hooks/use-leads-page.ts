"use client"

import { useMemo, useState } from "react"
import type React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { useAuth } from "@/app/hooks/use-auth"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { useCommandK } from "@/app/hooks/use-command-k"
import { navigateToLead } from "@/lib/navigation/navigation-helpers"
import type { LeadFilters } from "@/app/components/kanban-view"
import type { Lead } from "../types"
import { filterLeads, getDefaultLeadSort, groupLeadsByCompany, type LeadSortOption } from "../list-helpers"
import { useLeadsData } from "./use-leads-data"
import { useLeadJourneyStages } from "./use-lead-journey-stages"
import { useLeadsKanban } from "./use-leads-kanban"
import { useLeadOperations } from "./use-lead-operations"
import { useLeadsBulkActions } from "./use-leads-bulk-actions"
import { useLeadGrouping } from "./use-lead-grouping"
import { useKanbanEditAccess } from '@/app/hooks/use-kanban-edit-access'
import { leadGroupMoves } from '../lead-group-moves'

export function useLeadsPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const segmentId = searchParams?.get('segment_id') ?? undefined
  const defaultSort = getDefaultLeadSort(urlSort)
  const router = useRouter()
  const [itemsPerPage, setItemsPerPage] = useState(10)
  const [activeTab, setActiveTab] = useState("all")
  const [viewType, setViewType] = useMobileView("table")
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)
  const [filters, setFilters] = useState<LeadFilters>({
    status: [],
    segments: [],
    origin: [],
    journeyStages: []
  })
  const { currentSite } = useSite()
  const { user } = useAuth()
  const [sortBy, setSortBy] = useState<LeadSortOption>(defaultSort)
  const [expandedCompanies, setExpandedCompanies] = useState<Record<string, boolean>>({})

  const data = useLeadsData(currentSite, segmentId)
  const { dbLeads, loading, mutateLeads, searchQuery, setSearchQuery } = data
  const journey = useLeadJourneyStages(dbLeads, currentSite)
  const { leadJourneyStages } = journey
  const operations = useLeadOperations(currentSite, dbLeads, mutateLeads)
  const bulk = useLeadsBulkActions(currentSite, user, dbLeads, mutateLeads)

  useCommandK()

  const filteredLeads = useMemo(() => filterLeads([...dbLeads], activeTab, filters, leadJourneyStages, searchQuery, sortBy),
    [dbLeads, activeTab, filters, leadJourneyStages, searchQuery, sortBy])
  const siteId = currentSite?.id
  const canUpdateBoard = useKanbanEditAccess(siteId) && !!user && !data.leadsError
  const moves = useMemo(() => viewType === 'kanban' && canUpdateBoard && siteId
    ? leadGroupMoves(siteId, data.segments, mutateLeads) : undefined, [canUpdateBoard, siteId, viewType, data.segments, mutateLeads])
  const { groups: fieldGroups, field, selector: grouping } = useLeadGrouping(filteredLeads, data.segments, viewType === "kanban" ? "status" : "company", moves)
  const kanban = useLeadsKanban(currentSite, viewType, loading, mutateLeads, segmentId, !fieldGroups)
  const companyGroups = useMemo(() => viewType === "table" && !fieldGroups
    ? groupLeadsByCompany(filteredLeads, leadJourneyStages, expandedCompanies, sortBy) : [],
    [viewType, fieldGroups, filteredLeads, leadJourneyStages, expandedCompanies, sortBy])

  const pageScope = JSON.stringify([currentSite?.id, segmentId, activeTab, grouping.value])
  const [pagination, setPagination] = useState({ scope: pageScope, page: 1 })
  if (pagination.scope !== pageScope) setPagination({ scope: pageScope, page: 1 })
  const setCurrentPage = (page: number) => setPagination({ scope: pageScope, page })

  function handleItemsPerPageChange(value: string) {
    setItemsPerPage(Number(value))
    setCurrentPage(1)
  }
  
  const handleToggleCompanyExpansion = (companyKey: string) => {
    setExpandedCompanies(prev => ({
      ...prev,
      [companyKey]: !prev[companyKey]
    }))
  }

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value)
    setCurrentPage(1)
  }

  const handleLeadClick = (lead: Lead, order: Lead[] = []) => {
    navigateToLead({
      leadId: lead.id,
      leadName: lead.name,
      origin: { siteId: currentSite?.id, rows: order },
      router
    })
  };

  const handleApplyFilters = (newFilters: LeadFilters) => {
    setFilters(newFilters)
    setCurrentPage(1)
  }
  
  const handleClearFilters = () => {
    setFilters({
      status: [],
      segments: [],
      origin: [],
      journeyStages: []
    })
    setSearchQuery("")
    setCurrentPage(1)
  }
  
  const handleOpenFilterModal = () => {
    setIsFilterModalOpen(true)
  }

  return {
    ...data, ...journey, ...kanban, ...operations, ...bulk,
    segmentName: data.segments.find(segment => segment.id === segmentId)?.name,
    currentPage: pagination.page, itemsPerPage, activeTab, setActiveTab, viewType, setViewType,
    isFilterModalOpen, setIsFilterModalOpen, filters, sortBy,
    handleSortChange: (value: string) => setSortBy(value as LeadSortOption),
    filteredLeads, companyGroups, grouping, field, fieldGroups, canUpdateBoard, handlePageChange: setCurrentPage, handleItemsPerPageChange,
    handleToggleCompanyExpansion, handleSearchChange, handleLeadClick,
    handleApplyFilters, handleClearFilters, handleOpenFilterModal
  }
}
