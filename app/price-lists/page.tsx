"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { detailViewHref } from "@/lib/navigation/detail-view-navigation"
import { useState, useEffect } from "react"
import useSWR from "swr"
import { useRouter , useSearchParams} from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { listPriceLists } from "./actions"
import { PriceListParams } from "./types"
import { PriceList } from "@/app/types"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection, FilterSeparator } from "@/app/components/ui/mobile-filters-drawer"
import { SearchInput } from "@/app/components/ui/search-input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { PriceListDialog } from "./components/PriceListDialog"
import { PriceListsTable, PriceListsTableSkeleton } from "./components/PriceListsTable"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { cn } from "@/lib/utils"

export default function PriceListsPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { currentSite } = useSite()
  const { t } = useLocalization()
  const router = useRouter()

  const [page, setPage] = useState(1)
  const pageSize = 50
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingList, setEditingList] = useState<PriceList | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all")

  const fetcher = async (params: PriceListParams) => {
    const res = await listPriceLists(params)
    if (res.error) throw new Error(res.error)
    return res
  }

  const { data, error, isLoading, mutate } = useSWR(
    currentSite?.id ? { siteId: currentSite.id, page, pageSize } : null,
    fetcher
  )

  if (data && !error && !isLoading) {
    const lastPage = Math.max(1, Math.ceil(data.count / pageSize))
    if (page > lastPage) setPage(lastPage)
  }

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: { title: t("layout.sidebar.priceLists") || "Price Lists" },
    })
    window.dispatchEvent(event)
  }, [t])

  useEffect(() => {
    const handleCreate = () => {
      setEditingList(null)
      setIsCreateOpen(true)
    }
    window.addEventListener("price-lists:create", handleCreate)
    return () => window.removeEventListener("price-lists:create", handleCreate)
  }, [])

  const filteredLists =
    data?.data?.filter((list) => {
      if (statusFilter === "active" && !list.is_active) return false
      if (statusFilter === "inactive" && list.is_active) return false
      if (searchQuery) {
        const q = searchQuery.toLowerCase()
        if (!list.name?.toLowerCase().includes(q) && !list.code?.toLowerCase().includes(q)) {
          return false
        }
      }
      return true
    }) || []

  const openEdit = (list: PriceList) => {
    setEditingList(list)
    setIsCreateOpen(true)
  }

  const previewContent = usePreviewHandoff('priceLists', isLoading &&
    !error && !searchQuery && statusFilter === 'all' && page === 1 && sortBy === defaultSort)
  if (previewContent) return previewContent

  return (
    <div className="workspace-collection flex flex-1 flex-col bg-muted/30">
      <TopBarListState empty={isLoading || error || data?.count == null ? undefined : data.count === 0} />
      <StickyHeader>
        <div className="w-full pt-0">
          <div className="flex items-center justify-between gap-2 w-full">
            <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
              controls={<>
                <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
              </>}
            >
              <FilterContainer>
                <FilterSection zone="search" mobileOnly>
                  <SearchInput  placeholder={t("priceLists.search") || "Search price lists..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                </FilterSection>

                

                <FilterSection zone="tabs" title={t('common.status') || 'Estado'} className={cn(searchQuery && "max-md:hidden")}>
                  <Tabs
                    value={statusFilter}
                    onValueChange={(val) => {
                      setStatusFilter(val as "all" | "active" | "inactive")
                      setPage(1)
                    }}
                    className="flex-shrink-0 w-full md:w-auto"
                  >
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">{t("status.all") || "All"}</TabsTrigger>
                      <TabsTrigger value="active" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">{t("status.active") || "Active"}</TabsTrigger>
                      <TabsTrigger value="inactive" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">{t("status.inactive") || "Inactive"}</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </FilterSection>

                <FilterSection zone="search" desktopOnly>
                  <SearchInput  placeholder={t("priceLists.search") || "Search price lists..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}    className="w-full"  containerClassName="w-64" />
                </FilterSection>
              </FilterContainer>
            </MobileFiltersDrawer>
            

          </div>
        </div>
      </StickyHeader>

      <div className="flex flex-1 flex-col overflow-auto p-4 md:p-6">
        {!currentSite || isLoading || (!data && !error) ? (
          <PriceListsTableSkeleton />
        ) : error ? (
          <div className="p-6 text-center text-red-500">
            Failed to load price lists. {error.message}
          </div>
        ) : (
          <PriceListsTable
            lists={filteredLists}
            page={page}
            pageSize={pageSize}
            totalCount={data?.count ?? 0}
            onPageChange={setPage}
            onOpen={(id) => router.push(detailViewHref(currentSite?.id, "/price-lists", id, filteredLists))}
            onEdit={openEdit} />
        )}
      </div>

      {isCreateOpen && (
        <PriceListDialog
          open={isCreateOpen}
          onOpenChange={(open) => {
            setIsCreateOpen(open)
            if (!open) setEditingList(null)
          }}
          list={editingList}
          onSuccess={() => mutate()} />
      )}
    </div>
  )
}
