"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import React, { useRef } from "react"
import { useRouter , useSearchParams} from "next/navigation"
import { Button } from "@/app/components/ui/button"
import { Badge } from "@/app/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import {
  XCircle,
  Clock,
  LayoutGrid,
  CheckCircle2,
  Ban,
} from "@/app/components/ui/icons"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection, FilterSeparator } from "@/app/components/ui/mobile-filters-drawer"
import { ToolbarFilterButton } from "@/app/components/ui/toolbar-filter-button"
import { SearchInput } from "@/app/components/ui/search-input"
import { FilterModal } from "@/app/components/ui/filter-modal"
import { ViewSelector } from "@/app/components/view-selector"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { navigateToRequirement } from "@/lib/navigation/navigation-helpers"
import { safeReload } from "@/app/utils/safe-reload"
import { useLocalization } from "@/app/context/LocalizationContext"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { KanbanView } from "./kanban-view"
import { RequirementsTable, RequirementsTableSkeleton } from "./RequirementsTable"
import { useRequirementsList } from "./use-requirements-list"
import { useKanbanEditAccess } from '@/app/hooks/use-kanban-edit-access'
import { COMPLETION_STATUS, REQUIREMENT_STATUS, type Requirement } from "./types"
import { useOptimisticError } from "@/app/hooks/use-optimistic-error"
import { cn } from "@/lib/utils"

export default function RequirementsPage() {
  const { t } = useLocalization()
  const router = useRouter()
  const [viewMode, setViewMode] = useMobileView("table")
  const [isFilterModalOpen, setIsFilterModalOpen] = React.useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const list = useRequirementsList()
  const canEditBoard = useKanbanEditAccess(list.currentSite?.id)
  const [debouncedError, isMaskingError] = useOptimisticError(list.visibleError)

  const handleOpen = (requirement: Requirement, order = list.filteredRequirements) => {
    navigateToRequirement({
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      origin: { siteId: list.currentSite?.id, rows: order },
      router,
    })
  }

  const handleClearFilters = () => {
    list.handleClearFilters()
    if (searchInputRef.current) searchInputRef.current.value = ""
  }

  const activeFilterCount = list.filters.priority.length + list.filters.completionStatus.length + list.filters.segments.length
  const filtered = !!list.searchQuery.trim() || list.activeTab !== "all" || Object.values(list.filters).some(values => values.length > 0)
  const emptyTitle = t(filtered ? "requirements.empty.searchTitle" : "requirements.empty.noTitle")
  const emptyDescription = t(filtered ? "requirements.empty.searchDesc" : "requirements.empty.noDesc")

  const renderContent = () => {
    if (list.isLoading || isMaskingError || (!list.currentSite && !debouncedError)) {
      return <RequirementsTableSkeleton />
    }
    if (debouncedError) {
      return (
        <div className="mb-4 rounded-md border border-red-300 bg-red-50 p-4 text-red-800">
          <h3 className="mb-2 font-semibold">{t("requirements.error.loading") || "Error loading requirements"}</h3>
          <p>{debouncedError}</p>
          <button
            onClick={() => safeReload(false, "Requirements page error retry")}
            className="mt-2 rounded-md bg-red-100 px-4 py-2 text-red-800 hover:bg-red-200"
          >
            {t("requirements.error.retry") || "Retry"}
          </button>
        </div>
      )
    }
    if (!list.currentSite) {
      return (
        <div className="flex h-[300px] flex-col items-center justify-center p-8 text-center">
          <XCircle className="mb-4 h-12 w-12 text-muted-foreground" />
          <h3 className="mb-2 text-xl font-medium">{t("requirements.noSite.title") || "No site selected"}</h3>
          <p className="max-w-md text-muted-foreground">
            {t("requirements.noSite.desc") || "Please create or select a site to manage its requirements."}
          </p>
        </div>
      )
    }
    if (viewMode === "table") {
      return (
        <RequirementsTable
          requirements={list.filteredRequirements}
          currency={list.currentSite?.settings?.currency || "USD"}
          onOpen={handleOpen}
          onUpdateStatus={list.handleUpdateStatus}
          onUpdatePriority={list.handleUpdatePriority}
          emptyTitle={emptyTitle}
          emptyDescription={emptyDescription} />
      )
    }
    return (
      <KanbanView
        requirements={list.filteredRequirements}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        readOnly={!canEditBoard} onGroupMove={canEditBoard ? list.saveBoardMove : undefined}
        onUpdateRequirementStatus={(id, status) => list.saveBoardMove(id, 'status', status)}
        segments={list.segments}
        onRequirementClick={handleOpen}
        filters={list.filters}
        onOpenFilters={() => setIsFilterModalOpen(true)} />
    )
  }

  const previewContent = usePreviewHandoff('requirements', list.isLoading && !list.visibleError && !filtered && list.sortBy === 'priority')
  if (previewContent) return previewContent

  return (
    <div className="workspace-collection flex w-full min-w-0 flex-1 flex-col">
      <TopBarListState empty={list.listEmpty} />
      <FilterModal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        filters={list.filters}
        onApplyFilters={list.setFilters}
        segments={list.segments}
        completionStatusOptions={[COMPLETION_STATUS.PENDING, COMPLETION_STATUS.COMPLETED, COMPLETION_STATUS.REJECTED]}
        statusOptions={[
          REQUIREMENT_STATUS.IN_PROGRESS,
          REQUIREMENT_STATUS.ON_REVIEW,
          REQUIREMENT_STATUS.DONE,
          REQUIREMENT_STATUS.BACKLOG,
          REQUIREMENT_STATUS.CANCELED,
        ]} />

      <Tabs value={list.activeTab} onValueChange={list.setActiveTab} className="flex h-full min-h-0 w-full flex-1 flex-col">
        <StickyHeader>
          <div className="w-full pt-0">
              <div className="flex w-full items-center justify-between gap-4">
              <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
                controls={<>
                  {activeFilterCount > 0 ? (
                    <Button data-toolbar-icon-actions variant="ghost" size="sm" onClick={handleClearFilters} className="relative hidden md:flex"
                      aria-label={`${t("requirements.clearFilters") || "Clear"} (${activeFilterCount})`}
                      adornment={<Badge variant="outline" className="pointer-events-none absolute -right-1 -top-1 rounded-full px-1.5 py-0 text-[10px]">{activeFilterCount}</Badge>}>
                      <XCircle className="h-4 w-4" />
                      <span className="ml-2">{t("requirements.clearFilters") || "Clear"}</span>
                    </Button>
                  ) : null}
                  <SortDropdown sortBy={list.sortBy} setSortBy={list.setSortBy} title={t("requirements.sortBy") || "Sort by"}
                    options={[
                      { value: "priority", label: t("requirements.sort.priority") || "Priority" },
                      { value: "newest", label: t("requirements.sort.newest") || "Newest" },
                      { value: "budget", label: t("requirements.sort.budget") || "Budget" },
                    ]}
                  />

                  <ViewSelector currentView={viewMode} onViewChange={setViewMode} />
                </>}
              >
                <FilterContainer>
                  <FilterSection>
                    <ToolbarFilterButton label={t("common.filters") || "Filters"} count={activeFilterCount} onClick={() => setIsFilterModalOpen(true)} />
                  </FilterSection>
                  <FilterSection zone="search" mobileOnly>
                    <SearchInput  placeholder={t("requirements.search") || "Search requirements..."} value={list.searchQuery} onSearch={list.setSearchQuery} ref={searchInputRef} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                  </FilterSection>

                  

                  <FilterSection zone="tabs" title={t('common.status') || 'Status'}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("requirements.tabs.all") || "All Requirements"}>
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("requirements.tabs.all") || "All Requirements"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="pending" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("requirements.tabs.pending") || "Pending"}>
                        <Clock size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("requirements.tabs.pending") || "Pending"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="completed" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("requirements.tabs.completed") || "Completed"}>
                        <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("requirements.tabs.completed") || "Completed"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="rejected" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("requirements.tabs.rejected") || "Rejected"}>
                        <Ban size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("requirements.tabs.rejected") || "Rejected"}</span>
                      </TabsTrigger>
                    </TabsList>
                  </FilterSection>

                  <FilterSection zone="search" desktopOnly className="flex-row items-center gap-2 md:gap-2">
                    <SearchInput  placeholder={t("requirements.search") || "Search requirements..."} value={list.searchQuery} onSearch={list.setSearchQuery} ref={searchInputRef}    className="w-full border-border bg-background focus:border-muted-foreground/20 focus:ring-muted-foreground/20"  containerClassName="w-64" />
                  </FilterSection>
                </FilterContainer>
              </MobileFiltersDrawer>
              
            </div>
            </div>
        </StickyHeader>

        <div className={cn(
          "flex min-w-0 flex-1 flex-col overflow-y-auto bg-muted/30",
          viewMode === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8 space-y-4 overflow-x-hidden"
        )}>
              {["all", "pending", "completed", "rejected"].map((tab) => (
                <TabsContent
                  key={tab}
                  value={tab}
                  className="m-0 flex min-w-0 flex-1 flex-col gap-4 data-[state=inactive]:hidden"
                >
                  {renderContent()}
                </TabsContent>
              ))}
        </div>
      </Tabs>
    </div>
  )
}

export { createRequirement } from "./actions"
export type { Segment } from "./types"
