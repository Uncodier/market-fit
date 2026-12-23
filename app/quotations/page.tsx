"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { emptyFromCount } from "@/lib/navigation/list-state"
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { detailViewHref } from "@/lib/navigation/detail-view-navigation"
import React, { useState, useEffect } from "react"
import { isKnownDemoSite } from '@/lib/demo-data'
import { useWorkspaceQuotations, type WorkspaceQuote } from "./use-workspace-quotations"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SearchInput } from "@/app/components/ui/search-input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { LayoutGrid, FileText, CheckCircle2, Ban, Send } from "@/app/components/ui/icons"
import { useRouter , useSearchParams} from "next/navigation"
import { QuotesTable, QuotesTableSkeleton } from "@/app/components/documents/quotes-table"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"
import { useOptimisticLoadState } from "@/app/hooks/use-optimistic-error"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { cn } from "@/lib/utils"
import { useAuthContext } from "@/app/components/auth/auth-provider"

export default function QuotationsPage() {
  const { currentSite } = useSite()
  const { user } = useAuthContext()
  return currentSite && (user || isKnownDemoSite(currentSite.id)) ? <WorkspaceQuotations key={`${user?.id || 'demo'}:${currentSite.id}`} /> : <QuotesTableSkeleton />
}

function WorkspaceQuotations() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { currentSite } = useSite()
  const { t, locale } = useLocalization()
  const emptyCopy = collectionEmptyCopy(locale)
  const router = useRouter()

  const [page, setPage] = useState(1)
  const pageSize = 50
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const hasFilters = Boolean(searchQuery.trim()) || statusFilter !== "all"

  const { data, error, isLoading, reload } = useWorkspaceQuotations({
    siteId: currentSite!.id, page, pageSize, q: searchQuery, status: statusFilter, sort: sortBy,
  })
  const { error: visibleError, isLoading: showLoading } = useOptimisticLoadState(isLoading, error ?? null)

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: {
        title: t("quotations.list.breadcrumb") || "Quotations",
      },
    })
    window.dispatchEvent(event)
  }, [t])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    reload()
  }

  const rows = (data?.data || []).map((quote: WorkspaceQuote) => ({
    id: quote.id,
    entityName: quote.lead?.name || t("quotations.list.unknown") || "Unknown",
    entityEmail: quote.lead?.email || null,
    status: quote.status || "",
    validUntil: quote.valid_until || null,
    total: Number(quote.total) || 0,
    currency: quote.currency || "USD",
    createdAt: quote.created_at,
    tenderUrl: quote.purpose === "procurement" ? quote.tender_url : undefined,
  }))

  const previewContent = usePreviewHandoff('quotations', isLoading && !error && !hasFilters && page === 1 && sortBy === 'newest')
  if (previewContent) return previewContent

  return (
    <div className="flex-1 flex flex-col min-h-[calc(100vh-var(--topbar-height,64px))] bg-muted/30">
      <TopBarListState empty={isLoading || error ? undefined : emptyFromCount(data?.count, !searchQuery && statusFilter === "all")} />
      <Tabs value={statusFilter} onValueChange={(val) => { setStatusFilter(val); setPage(1); }} className="flex-1 flex flex-col w-full h-full min-h-0">
        <StickyHeader>
          <div className="w-full pt-0">
            <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
              controls={<>
                <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
              </>}
            >
              <FilterContainer>
                <FilterSection zone="search" mobileOnly>
                  <form onSubmit={handleSearch} className="w-full">
                    <SearchInput  placeholder={t("quotations.list.search") || "Search quotations..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                  </form>
                </FilterSection>

                

                <FilterSection zone="tabs" title={t('common.status') || 'Estado'} className={cn(searchQuery && "max-md:hidden")}>
                  <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                    <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                      <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                      <span className="tab-label">{t("quotations.list.filters.all") || "All"}</span>
                    </TabsTrigger>
                    <TabsTrigger value="draft" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                      <FileText size={13} className="shrink-0 md:!hidden" />
                      <span className="tab-label">{t("quotations.list.filters.draft") || "Draft"}</span>
                    </TabsTrigger>
                    <TabsTrigger value="sent" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                      <Send size={13} className="shrink-0 md:!hidden" />
                      <span className="tab-label">{t("quotations.list.filters.sent") || "Sent"}</span>
                    </TabsTrigger>
                    <TabsTrigger value="accepted" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                      <span className="tab-label">{t("quotations.list.filters.accepted") || "Accepted"}</span>
                    </TabsTrigger>
                    <TabsTrigger value="rejected" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                      <Ban size={13} className="shrink-0 md:!hidden" />
                      <span className="tab-label">{t("quotations.list.filters.rejected") || "Rejected"}</span>
                    </TabsTrigger>
                  </TabsList>
                </FilterSection>

                <FilterSection zone="search" desktopOnly>
                  <form onSubmit={handleSearch} className="w-auto">
                    <SearchInput  placeholder={t("quotations.list.search") || "Search quotations..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}    className="w-full"  containerClassName="w-full md:w-[240px]" />
                  </form>
                </FilterSection>
              </FilterContainer>
            </MobileFiltersDrawer>

          </div>
        </StickyHeader>

        <div className="flex-1 p-4 md:p-6 overflow-auto">
          {!currentSite || showLoading ? (
            <QuotesTableSkeleton />
          ) : visibleError ? (
            <div className="text-center text-red-500 p-4">
              {t("quotations.list.errorLoading") || "Error loading quotations"}
            </div>
          ) : (
            <QuotesTable
              rows={rows}
              page={page}
              pageSize={pageSize}
              totalCount={data?.count ?? 0}
              entityColumnLabel={t("quotations.list.table.client") || "Client"}
              emptyTitle={t("quotations.list.empty.title") || "No quotations found"}
              emptyDescription={hasFilters ? emptyCopy.tryFilters : emptyCopy.quotations}
              onPageChange={setPage}
              onRowClick={(id) => router.push(detailViewHref(currentSite?.id, "/quotations", id, rows))} />
          )}
        </div>
      </Tabs>
    </div>
  )
}
