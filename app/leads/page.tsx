"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import React from "react"
import { Button } from "@/app/components/ui/button"
import { SearchInput } from "@/app/components/ui/search-input"
import { Badge } from "@/app/components/ui/badge"
import { MessageSquare, LayoutGrid, PlusCircle, Star, TrendingDown, Ban, TrendingUp, Users, XCircle } from "@/app/components/ui/icons"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { ToolbarFilterButton } from "@/app/components/ui/toolbar-filter-button"
import { KanbanView } from "@/app/components/kanban-view"
import { LeadFilterModal } from "@/app/components/ui/lead-filter-modal"
import { AttributionModal } from "./components/AttributionModal"
import { GroupedLeadsTable } from "./components/grouped-leads-table"
import { LeadFieldBoard } from "./components/LeadFieldBoard"
import { LeadsTableSkeleton } from "./components/LeadsTableSkeleton"
import { LeadsBulkActions } from "./components/LeadsBulkActions"
import { LeadsToolbar } from "./components/LeadsToolbar"
import { LeadsTransferActions } from "./components/LeadsTransferActions"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"
import { useLeadsPage } from "./hooks/use-leads-page"
import { useOptionalSite } from "@/app/context/SiteContext"
import { getDemoSiteId, isDemoSiteId } from "@/lib/demo-utils"
import { DemoClientsList } from "./components/DemoClientsList"
import LeadsLoading from "./loading"

interface LeadsContextType {
  segments: Array<{ id: string; name: string }>
}

const LeadsContext = React.createContext<LeadsContextType>({
  segments: []
})


export default function LeadsPage() {
  const site = useOptionalSite()
  const { t } = useLocalization()
  // SWR has no key while the workspace is resolving, so isLoading alone is false.
  if (site && !site.currentSite?.id && site.isLoading) return <LeadsLoading />
  const siteId = getDemoSiteId() || site?.currentSite?.id
  if (siteId && isDemoSiteId(siteId)) return <DemoClientsList key={siteId} siteId={siteId} />
  if (site && !siteId) return <p role="status" className="p-6 text-sm text-muted-foreground">{t('noSiteSelected')}</p>
  return <LiveLeadsPage />
}

function LiveLeadsPage() {
  const { t, locale } = useLocalization()
  const emptyCopy = collectionEmptyCopy(locale)
  const {
    segments, segmentName, listEmpty, loading, leadsError, isLeadsValidating, hasLeadsData, mutateLeads,
    searchTotalCount, allLeadsTotalCount, searchQuery, userData,
    currentPage, itemsPerPage, activeTab, setActiveTab, viewType, setViewType,
    isFilterModalOpen, setIsFilterModalOpen, filters, sortBy, handleSortChange,
    forceReload, leadJourneyStages, isLoadingJourneyStages, reloadingLeads,
    invalidateJourneyStageCache, kanbanPagination, totalCounts, handleLoadMoreKanban,
    showAttributionModal, setShowAttributionModal, pendingStatusChange,
    handleUpdateLead, handleDeleteLead, handleImportLeads, handleExportLeads,
    handleUpdateLeadStatus, handleAttributionConfirm, handleAttributionCancel,
    selectedLeads, setSelectedLeads, isBulkActionLoading,
    handleBulkDelete, handleBulkAssign, handleBulkStatusChange,
    dbLeads, filteredLeads, companyGroups, field, fieldGroups, grouping, canUpdateBoard, handlePageChange, handleItemsPerPageChange,
    handleToggleCompanyExpansion, handleSearchChange, handleLeadClick,
    handleApplyFilters, handleClearFilters, handleOpenFilterModal
  } = useLeadsPage()
  const emptyTitle = listEmpty ? emptyCopy.leadsEmpty : emptyCopy.leadsNoMatches
  const emptyDescription = listEmpty ? emptyCopy.leads : emptyCopy.tryFilters

  const previewContent = usePreviewHandoff('leads', loading &&
    !leadsError && !searchQuery && activeTab === 'all' && currentPage === 1 && sortBy === 'newest' &&
    !Object.values(filters).some(values => values.length))
  if (previewContent) return previewContent

  return (
    <LeadsContext.Provider value={{ segments }}>
    <TopBarListState empty={listEmpty} />
    <div className="workspace-collection flex w-full min-w-0 flex-1 flex-col">
      {/* Attribution Modal */}
      {canUpdateBoard && pendingStatusChange && (pendingStatusChange.newStatus === "converted" || pendingStatusChange.newStatus === "lost") && (
        <AttributionModal
          isOpen={showAttributionModal}
          onOpenChange={setShowAttributionModal}
          leadName={pendingStatusChange.leadName}
          statusType={pendingStatusChange.newStatus as "converted" | "lost"}
          onConfirm={handleAttributionConfirm}
          onCancel={handleAttributionCancel} />
      )}
      
      {/* Filter modal */}
      <LeadFilterModal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        filters={filters}
        onApplyFilters={handleApplyFilters}
        segments={segments} />
      
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col w-full h-full min-h-0">
        <StickyHeader>
          {segmentName && <Badge variant="secondary" className="mb-2">{segmentName}</Badge>}
          <div className="w-full pt-0">
            {selectedLeads.size > 0 ? (
              <LeadsBulkActions
                isLoading={isBulkActionLoading}
                onCancel={() => setSelectedLeads(new Set())}
                onAssign={handleBulkAssign}
                onStatusChange={handleBulkStatusChange}
                onDelete={handleBulkDelete}
              />
            ) : (
              <div className="flex w-full min-w-0 items-center justify-between gap-2 md:flex-wrap md:py-2">
                <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
                  mobileActions={null}
                  actions={<LeadsTransferActions segments={segments} onImportLeads={handleImportLeads} onExportLeads={handleExportLeads} />}
                  controls={<LeadsToolbar sortBy={sortBy} onSortChange={handleSortChange} grouping={grouping} currentView={viewType} onViewChange={setViewType} />}
                >
                  <FilterContainer>
                    <FilterSection zone="search" mobileOnly>
                      <SearchInput  
                        placeholder="Search leads..."
                        value={searchQuery}
                        onChange={handleSearchChange}
                        alwaysExpanded
                        className="bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"
                        containerClassName="w-full"
                      />
                    </FilterSection>

                    

                    <FilterSection zone="tabs" title={t('common.status') || 'Status'} className={cn("md:min-w-0", searchQuery && "max-md:hidden")}>
                      <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                        <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.all') || 'All Companies'}>
                          <LayoutGrid size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.all') || 'All Companies'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="new" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.new') || 'New'}>
                          <PlusCircle size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.new') || 'New'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="contacted" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.contacted') || 'Contacted'}>
                          <MessageSquare size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.contacted') || 'Contacted'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="qualified" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.qualified') || 'Qualified'}>
                          <Star size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.qualified') || 'Qualified'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="cold" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.cold') || 'Cold'}>
                          <TrendingDown size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.cold') || 'Cold'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="converted" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.converted') || 'Converted'}>
                          <TrendingUp size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.converted') || 'Converted'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="lost" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.lost') || 'Lost'}>
                          <XCircle size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.lost') || 'Lost'}</span>
                        </TabsTrigger>
                        <TabsTrigger value="not_qualified" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('leads.tabs.notQualified') || 'Not Qualified'}>
                          <Ban size={13} className="mr-2 md:mr-0" />
                          <span className="tab-label">{t('leads.tabs.notQualified') || 'Not Qualified'}</span>
                        </TabsTrigger>
                      </TabsList>
                    </FilterSection>
                    
                    <FilterSection className={cn("flex flex-col md:flex-row items-stretch md:items-center gap-2 mt-2 md:mt-0 md:shrink-0", searchQuery && "max-md:hidden")}>
                      <ToolbarFilterButton label={t("common.filters") || "Filters"} onClick={handleOpenFilterModal}
                        count={filters.status.length + filters.segments.length + filters.origin.length} />

                      {(filters.status.length > 0 || filters.segments.length > 0 || filters.origin.length > 0) && (
                        <Button variant="ghost" size="sm" onClick={handleClearFilters} className="w-full md:w-auto h-10 md:h-9 rounded-md md:rounded-full">
                          <XCircle className="h-4 w-4" />
                          <span className="ml-2">{t('leads.filters.clear') || 'Clear filters'}</span>
                        </Button>
                      )}
                    </FilterSection>

                    <FilterSection zone="search" desktopOnly className="md:shrink-0">
                      <SearchInput  
                        placeholder="Search leads..."
                        value={searchQuery}
                        onChange={handleSearchChange}
                        className="bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"
                      />
                    </FilterSection>
                    <FilterSection mobileOnly>
                      <LeadsTransferActions mobile segments={segments} onImportLeads={handleImportLeads} onExportLeads={handleExportLeads} />
                    </FilterSection>
                  </FilterContainer>
                </MobileFiltersDrawer>
              </div>
            )}
          </div>
        </StickyHeader>
        
      <div className={cn(
        "flex min-w-0 flex-1 flex-col overflow-y-auto bg-muted/30",
        viewType === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8 space-y-4 overflow-x-hidden"
      )}>
              {leadsError && (
                <div role="alert" className="space-y-3 p-6">
                  <p>Unable to load leads. Please try again.</p>
                  <Button variant="outline" disabled={isLeadsValidating} onClick={() => void mutateLeads()}>
                    {t('common.retry') || 'Retry'}
                  </Button>
                </div>
              )}
              {loading || (!hasLeadsData && !leadsError) ? (
              <LeadsTableSkeleton />
             ) : leadsError && (!hasLeadsData || filteredLeads.length === 0) ? null : viewType === "kanban" && hasLeadsData && filteredLeads.length === 0 ? (
               <div className="mx-4 flex flex-1 flex-col md:mx-6"><EmptyCard fill icon={<Users />} title={emptyTitle} description={emptyDescription} /></div>
             ) : (
              <>
                {["all", "new", "contacted", "qualified", "cold", "converted", "lost", "not_qualified"].map(tabValue => (
                  <TabsContent key={tabValue} value={tabValue} className="m-0 flex min-w-0 flex-1 flex-col data-[state=inactive]:hidden">
                  {viewType === "table" ? (
                      <GroupedLeadsTable
                        companyGroups={companyGroups}
                        fieldGroups={fieldGroups}
                        emptyCopy={{ title: emptyTitle, description: emptyDescription }}
                      currentPage={currentPage}
                      itemsPerPage={itemsPerPage}
                      totalLeads={searchTotalCount ?? allLeadsTotalCount}
                      loadedLeadCount={dbLeads.length}
                        totalCompanies={companyGroups.length}
                      onPageChange={handlePageChange}
                      onItemsPerPageChange={handleItemsPerPageChange}
                      onLeadClick={handleLeadClick}
                      forceReload={forceReload}
                      invalidateJourneyStageCache={invalidateJourneyStageCache}
                      onUpdateLead={handleUpdateLead}
                      onDeleteLead={handleDeleteLead}
                      userData={userData}
                        onToggleCompanyExpansion={handleToggleCompanyExpansion}
                      segments={segments}
                        leadJourneyStages={leadJourneyStages}
                        isLoadingJourneyStages={isLoadingJourneyStages}
                        reloadingLeads={reloadingLeads}
                        selectedLeads={selectedLeads}
                        onSelectLeads={setSelectedLeads} />
                  ) : fieldGroups ? (
                    <LeadFieldBoard key={field?.value} field={field} groups={fieldGroups} leads={filteredLeads} onLeadClick={handleLeadClick}
                      userData={userData} onUpdateLead={handleUpdateLead} invalidateJourneyStageCache={invalidateJourneyStageCache} />
                  ) : (
                    <KanbanView
                      leads={filteredLeads}
                      onUpdateLeadStatus={canUpdateBoard ? handleUpdateLeadStatus : undefined}
                      segments={segments}
                      onLeadClick={handleLeadClick}
                      filters={filters}
                      onOpenFilters={handleOpenFilterModal}
                      onUpdateLead={handleUpdateLead}
                      userData={userData}
                      kanbanPagination={kanbanPagination}
                      onLoadMore={handleLoadMoreKanban}
                      totalCounts={totalCounts} />
                  )}
                </TabsContent>
                ))}
              </>
            )}
        </div>
      </Tabs>
    </div>
    </LeadsContext.Provider>
  )
}
