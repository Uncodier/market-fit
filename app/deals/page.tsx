"use client"

// app/deals/page.tsx needs to use Kanban view as default

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useState, useEffect, useMemo } from "react"
import useSWR from "swr"
import { useRouter} from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { getDeals } from "./actions"
import { Deal } from "./types"
import { DealsTable } from "./components/DealsTable"
import { DealsKanban, DealsKanbanSkeleton } from "./components/DealsKanban"
import { updateDeal } from "./actions"
import { toast } from "sonner"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SearchInput } from "@/app/components/ui/search-input"
import { Briefcase } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/app/components/ui/skeleton"
import { ViewSelector } from "@/app/components/view-selector"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { useLocalization } from "@/app/context/LocalizationContext"
import { navigateToDeal } from "@/lib/navigation/navigation-helpers"
import { IsEmpty } from "@/app/components/ui/empty-state"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs"
import { LayoutGrid, Target, XCircle, TrendingUp } from "@/app/components/ui/icons"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { Button } from "@/app/components/ui/button"
import { GroupingSelector } from "@/app/components/ui/grouping-selector"
import { useCollectionGrouping } from "@/app/hooks/use-collection-grouping"
import { dealGroupingFields, dealTablePage } from "./deal-grouping"
import { useKanbanEditAccess } from '@/app/hooks/use-kanban-edit-access'
import { dealCompanyMove } from './deal-company-move'

const EMPTY_DEALS: Deal[] = []
const TABLE_GROUPS = ['none', 'stage'] as const

function DealsTableSkeleton() {
  return (
    <div className="border rounded-xl bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-[200px]"><Skeleton className="h-4 w-24" /></TableHead>
            <TableHead className="w-[140px]"><Skeleton className="h-4 w-16" /></TableHead>
            <TableHead className="w-[120px]"><Skeleton className="h-4 w-20" /></TableHead>
            <TableHead className="w-[130px]"><Skeleton className="h-4 w-16" /></TableHead>
            <TableHead className="w-[130px]"><Skeleton className="h-4 w-16" /></TableHead>
            <TableHead className="w-[160px]"><Skeleton className="h-4 w-20" /></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array(5).fill(0).map((_, index) => (
            <TableRow key={index}>
              <TableCell><Skeleton className="h-4 w-32" /></TableCell>
              <TableCell><Skeleton className="h-4 w-24" /></TableCell>
              <TableCell><Skeleton className="h-4 w-20" /></TableCell>
              <TableCell><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
              <TableCell><Skeleton className="h-4 w-16" /></TableCell>
              <TableCell><Skeleton className="h-6 w-24 rounded border" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export default function DealsPage() {
  const { t, locale } = useLocalization()
  const emptyCopy = collectionEmptyCopy(locale)
  const router = useRouter()
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(10)
  const [activeTab, setActiveTab] = useState("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [viewType, setViewType] = useMobileView("kanban")
  const { currentSite, isLoading: siteLoading, error: siteError, refreshSites } = useSite()
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "value_desc" | "value_asc">("newest")

  const { data: dbDealsData, error: dealsError, isLoading: loading, isValidating, mutate: mutateDeals } = useSWR(
    currentSite?.id ? ['deals', currentSite.id] : null,
    async ([, siteId]) => {
      const result = await getDeals(siteId)
      if (result.error || !Array.isArray(result.deals)) throw new Error('Unable to load deals')
      return result.deals
    },
    {}
  )

  const dbDeals = dbDealsData ?? EMPTY_DEALS
  const pending = dbDealsData === undefined && !dealsError && (siteLoading || (Boolean(currentSite?.id) && loading))
  const hasVisibleData = dbDeals.length > 0

  useEffect(() => {
    const refreshWindow = window as Window & { refreshDealsList?: () => Promise<Deal[] | undefined> }
    refreshWindow.refreshDealsList = () => mutateDeals()
    return () => { delete refreshWindow.refreshDealsList }
  }, [mutateDeals])


  const filteredDeals = useMemo(() => {
    let filtered = [...dbDeals]
    
    // Status tab filter
    if (activeTab !== "all") {
      filtered = filtered.filter(deal => deal.status === activeTab)
    }

    // Search query filter
    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      filtered = filtered.filter(deal => 
        deal.name?.toLowerCase().includes(q) ||
        deal.companies?.name?.toLowerCase().includes(q) ||
        deal.company?.name?.toLowerCase().includes(q)
      )
    }

    // Sort logic
    filtered = filtered.sort((a, b) => {
      const dateA = new Date(a.created_at || 0).getTime()
      const dateB = new Date(b.created_at || 0).getTime()
      const valueA = a.amount || 0
      const valueB = b.amount || 0
      
      if (sortBy === 'newest') return dateB - dateA
      if (sortBy === 'oldest') return dateA - dateB
      if (sortBy === 'value_desc') return valueB - valueA
      if (sortBy === 'value_asc') return valueA - valueB
      return 0
    })

    return filtered
  }, [activeTab, dbDeals, searchQuery, sortBy])
  const siteId = currentSite?.id
  const canUpdateBoard = useKanbanEditAccess(siteId) && !dealsError && !siteError
  const candidates = useMemo(() => dealGroupingFields(t, siteId && canUpdateBoard && viewType === 'kanban'
    ? dealCompanyMove(siteId, mutateDeals) : undefined), [t, siteId, canUpdateBoard, viewType, mutateDeals])
  const grouping = useCollectionGrouping(filteredDeals, candidates, viewType === 'table' ? TABLE_GROUPS : 'stage')
  const page = Math.min(currentPage, Math.max(1, Math.ceil(filteredDeals.length / itemsPerPage)))
  const table = useMemo(() => dealTablePage(filteredDeals, viewType === 'table' && grouping.value !== 'none',
    grouping.field, t('collectionGrouping.missing'), page, itemsPerPage), [filteredDeals, grouping.field, grouping.value, itemsPerPage, page, t, viewType])

  const handlePageChange = (page: number) => setCurrentPage(page)
  
  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    setCurrentPage(1)
  }
  
  const handleItemsPerPageChange = (value: string) => {
    setItemsPerPage(Number(value))
    setCurrentPage(1)
  }

  const handleDealClick = (deal: Deal, order = filteredDeals) => {
    navigateToDeal({ dealId: deal.id, dealName: deal.name, router, origin: { siteId: currentSite?.id, rows: order } })
  }

  const handleUpdateDealStage = async (dealId: string, newStage: string) => {
    if (!canUpdateBoard || !dbDeals.some(deal => deal.id === dealId && deal.site_id === siteId && deal.stage !== newStage)) return
    let newStatus: Deal["status"] = "open"
    if (newStage === "closed_won") newStatus = "won"
    if (newStage === "closed_lost") newStatus = "lost"

    // Optimistic update
    mutateDeals(
      (prevDeals = []) => 
        prevDeals.map(deal => 
          deal.id === dealId ? { ...deal, stage: newStage as Deal["stage"], status: newStatus } : deal
        ),
      { revalidate: false }
    )

    try {
      const result = await updateDeal({ id: dealId, site_id: siteId, stage: newStage as Deal["stage"], status: newStatus })
      if (result.error) {
        toast.error(result.error)
        // Revert on error
        mutateDeals()
      } else {
        toast.success(t('deals.success.updated') || "Deal stage updated")
      }
    } catch (error) {
      console.error("Error updating deal stage:", error)
      toast.error(t('deals.error.updateFailed') || "Failed to update deal stage")
      // Revert on error
      mutateDeals()
    }
  }

  const previewContent = usePreviewHandoff('deals', pending &&
    !siteError && !searchQuery && activeTab === 'all' && currentPage === 1 && sortBy === 'newest')
  if (previewContent) return previewContent

  return (
    <div className={cn(
      "workspace-collection flex w-full min-w-0 flex-1 flex-col bg-muted/30",
      viewType !== "kanban" && "h-[calc(100dvh-var(--topbar-height,64px))]"
    )}>
      <TopBarListState empty={currentSite?.id && !siteLoading && !siteError && !loading && !dealsError && dbDealsData ? dbDealsData.length === 0 : undefined} />
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full flex-1 flex flex-col min-h-0">
        <StickyHeader className="border-b min-h-[var(--workspace-header-height)] bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="w-full pt-0">
              <div className="flex items-center justify-between w-full">
              <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
                controls={<>
                  <GroupingSelector value={grouping.value} onChange={value => { grouping.onChange(value); setCurrentPage(1) }}
                    defaults={[...(viewType === 'table' ? [{ value: 'none', label: t('collectionGrouping.none') }] : []),
                      { value: 'stage', label: t('deals.table.stage') }]} suggestions={grouping.suggestions} />
                  <SortDropdown sortBy={sortBy} setSortBy={setSortBy} options={[
                    { value: "newest", label: t('deals.sort.newest') || 'Newest' },
                    { value: "oldest", label: t('deals.sort.oldest') || 'Oldest' },
                    { value: "value_desc", label: t('deals.sort.valueDesc') || 'Highest Value' },
                    { value: "value_asc", label: t('deals.sort.valueAsc') || 'Lowest Value' }
                  ]} />
                  <ViewSelector currentView={viewType} onViewChange={setViewType} />
                </>}
              >
                <FilterContainer>
                  <FilterSection zone="search" mobileOnly>
                    <SearchInput placeholder={t('deals.search') || "Search deals..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true} className="w-full h-10 md:h-9" containerClassName="w-full" />
                  </FilterSection>

                  

                  <FilterSection zone="tabs" title={t('common.status') || 'Status'}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('deals.tabs.all') || "All Deals"}>
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('deals.tabs.all') || 'All Deals'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="open" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('deals.tabs.open') || "Open Deals"}>
                        <Target size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('deals.tabs.openTitle') || 'Open'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="won" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('deals.tabs.won') || "Won Deals"}>
                        <TrendingUp size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('deals.tabs.wonTitle') || 'Won'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="lost" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('deals.tabs.lost') || "Lost Deals"}>
                        <XCircle size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('deals.tabs.lostTitle') || 'Lost'}</span>
                      </TabsTrigger>
                    </TabsList>
                  </FilterSection>

                  <FilterSection zone="search" desktopOnly>
                    <SearchInput placeholder={t('deals.search') || "Search deals..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20" containerClassName="w-64" />
                  </FilterSection>
                </FilterContainer>
              </MobileFiltersDrawer>

            </div>
          </div>
        </StickyHeader>
        
        <div className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col bg-muted/30",
          viewType === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8 space-y-4 overflow-y-auto overflow-x-hidden"
        )}>
              {pending ? (
              <div role="status" aria-label={t('deals.loading') || 'Loading deals'} aria-busy="true">
                {viewType === "table" ? <DealsTableSkeleton /> : <DealsKanbanSkeleton />}
              </div>
            ) : !currentSite?.id ? (
              <div role={siteError ? 'alert' : 'status'} className="space-y-3 p-6">
                <p>{siteError ? t('deals.siteError') || 'Unable to load your site. Please try again.' : t('deals.selectSite') || 'Select a site to view deals.'}</p>
                <Button variant="outline" disabled={siteLoading} onClick={() => void refreshSites()}>{t('common.retry') || 'Retry'}</Button>
              </div>
            ) : (
              <>
              {dealsError && <div role="alert" className="space-y-3 p-6">
                <p>{t('deals.loadError') || 'Unable to load deals. Please try again.'}</p>
                <Button variant="outline" disabled={isValidating} onClick={() => void mutateDeals()}>{t('common.retry') || 'Retry'}</Button>
              </div>}
              {dealsError && (!hasVisibleData || filteredDeals.length === 0) ? null : filteredDeals.length === 0 ? (
              <IsEmpty 
                className="flex-1"
                icon={<Briefcase className="h-10 w-10 text-muted-foreground" />}
                title={hasVisibleData ? emptyCopy.dealsNoMatches : t('deals.empty.title') || "No deals found"}
                description={hasVisibleData ? emptyCopy.tryFilters : emptyCopy.deals}
                variant="fancy" />
            ) : (
              <>
                {["all", "open", "won", "lost"].map(tabValue => (
                  <TabsContent key={tabValue} value={tabValue} className={viewType === "kanban" ? "m-0" : "m-0 h-full"}>
                    {viewType === "table" ? (
                      <DealsTable
                        deals={table.rows}
                        groupHeaders={table.headers}
                        currentPage={page}
                        itemsPerPage={itemsPerPage}
                        totalDeals={filteredDeals.length}
                        onPageChange={handlePageChange}
                        onItemsPerPageChange={handleItemsPerPageChange}
                        onDealClick={deal => handleDealClick(deal, table.ordered)} />
                    ) : (
                      <DealsKanban 
                        field={grouping.field}
                        deals={filteredDeals} 
                        onDealClick={handleDealClick} 
                        onUpdateDealStage={canUpdateBoard ? handleUpdateDealStage : undefined} />
                    )}
                  </TabsContent>
                ))}
              </>
            )}
              </>
            )}
        </div>
      </Tabs>
    </div>
  )
}
