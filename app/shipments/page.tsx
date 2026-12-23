"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { emptyFromCount } from "@/lib/navigation/list-state"
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import React, { useState, useEffect } from "react"
import useSWR from "swr"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { assignShipmentCourier, listShipments, updateShipmentStatus, updateShipmentTracking } from "./actions"
import { useKanbanEditAccess } from '@/app/hooks/use-kanban-edit-access'
import type { ShipmentParams, ShipmentWithRelations } from "./types"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SearchInput } from "@/app/components/ui/search-input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectIconTrigger } from "@/app/components/ui/select"
import { MapPin, Send, LayoutGrid, Clock, Package, Truck, CheckCircle2 } from "@/app/components/ui/icons"
import { toast } from "sonner"
import { ViewSelector } from "@/app/components/view-selector"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { KanbanView } from "./components/KanbanView"
import { ShipmentsTable, ShipmentsTableSkeleton } from "./components/ShipmentsTable"
import { listLocations } from "@/app/inventory/actions"
import { cn } from "@/lib/utils"
import { navigateToShipment } from "@/lib/navigation/navigation-helpers"
import { useRouter , useSearchParams} from "next/navigation"
import { CreateShipmentDialog } from "./components/CreateShipmentDialog"
import { EmptyCard } from "@/app/components/ui/empty-card"

import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { useShipmentsRealtime } from "./hooks/useShipmentsRealtime"
import { marketplaceMetadata } from "@/lib/marketplace/presentation"
import { useOptionalPermissions } from "@/app/context/PermissionContext"

export default function ShipmentsPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { currentSite } = useSite()
  const { t } = useLocalization()
  const router = useRouter()
  const permissions = useOptionalPermissions()
  const canMove = useKanbanEditAccess(currentSite?.id)

  const [page, setPage] = useState(1)
  const pageSize = 50
  const [searchQuery, setSearchQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [locationFilter, setLocationFilter] = useState("all")
  const [viewType, setViewType] = useMobileView("table")
  const filtered = !!searchQuery.trim() || statusFilter !== "all" || locationFilter !== "all" || page > 1

  const { data: locationsData } = useSWR(
    currentSite?.id ? ["locations", currentSite.id] : null,
    () => listLocations(currentSite!.id)
  )
  const locations = locationsData?.data || []

  const fetcher = async (params: ShipmentParams) => {
    const res = await listShipments(params)
    if (res.error) throw new Error(res.error)
    return res
  }

  const { data, error, isLoading, mutate } = useSWR(
    currentSite?.id
      ? { siteId: currentSite.id, page, pageSize, q: searchQuery, status: statusFilter, locationId: locationFilter, sort: sortBy }
      : null,
    fetcher
  )

  useShipmentsRealtime(currentSite?.id, () => mutate())

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: {
        title: t("layout.sidebar.shipments") || "Shipments",
      },
    })
    window.dispatchEvent(event)
  }, [t])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    mutate()
  }

  const handleUpdateShipmentStatus = async (shipmentId: string, newStatus: string) => {
    if (!currentSite?.id) return
    if (!permissions?.capabilities || !permissions.can("update") || marketplaceMetadata(data?.data.find((shipment) => shipment.id === shipmentId)?.metadata)) return

    // Optimistic update
    mutate(data => {
      if (!data) return data;
      return {
        ...data,
        data: data.data.map((shipment) =>
          shipment.id === shipmentId ? { ...shipment, status: newStatus as ShipmentWithRelations["status"] } : shipment
        )
      }
    }, { revalidate: false })

    try {
      const result = await updateShipmentStatus(currentSite.id, shipmentId, newStatus)
      if (result.error) {
        toast.error(result.error)
        mutate() // Revert
        return
      }
      toast.success("Shipment status updated")
      mutate()
    } catch {
      toast.error("Error updating shipment")
      mutate() // Revert
    }
  }

  const previewContent = usePreviewHandoff('shipments', isLoading && !error && !filtered && sortBy === 'newest')
  if (previewContent) return previewContent

  return (
    <div className="workspace-collection flex flex-1 flex-col bg-muted/30">
      <TopBarListState empty={isLoading || error ? undefined : emptyFromCount(data?.count, !searchQuery && statusFilter === "all" && locationFilter === "all")} />
      <CreateShipmentDialog />
      <Tabs value={statusFilter} onValueChange={(val) => { setStatusFilter(val); setPage(1); }} className="flex-1 flex flex-col w-full h-full min-h-0">
        <StickyHeader>
          <div className="w-full pt-0">
              <div className="flex items-center justify-between gap-2 w-full">
              <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
                controls={<>
                  <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
                  <ViewSelector currentView={viewType} onViewChange={setViewType} />
                </>}
              >
                <FilterContainer>
                  <FilterSection zone="search" mobileOnly>
                    <form onSubmit={handleSearch} className="w-full">
                      <SearchInput  placeholder={t("shipments.search") || "Search tracking or customer..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                    </form>
                  </FilterSection>
                  
                  
                  
                  <FilterSection zone="tabs" title={t('common.status') || 'Status'} className={cn(searchQuery && "max-md:hidden")}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">All</span>
                      </TabsTrigger>
                      <TabsTrigger value="pending" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <Clock size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">Pending</span>
                      </TabsTrigger>
                      <TabsTrigger value="preparing" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <Package size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">Preparing</span>
                      </TabsTrigger>
                      <TabsTrigger value="shipped" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <Send size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">Shipped</span>
                      </TabsTrigger>
                      <TabsTrigger value="in_transit" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <Truck size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">In Transit</span>
                      </TabsTrigger>
                      <TabsTrigger value="delivered" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">Delivered</span>
                      </TabsTrigger>
                    </TabsList>
                  </FilterSection>

                  {locations.length > 0 && (
                    <FilterSection className={cn(searchQuery && "max-md:hidden")} title={t('common.location') || 'Location'}> 
                      <Select value={locationFilter}
                        onValueChange={(val) => { setLocationFilter(val); setPage(1); }}
                      >
                        <SelectIconTrigger label={t("common.location")} tooltipLabel={locations.find(location => location.id === locationFilter)?.name || t("common.allLocations")}>
                          <MapPin className="h-4 w-4" aria-hidden />
                        </SelectIconTrigger>
                        <SelectContent>
                          <SelectItem value="all">{t('common.allLocations') || "All Locations"}</SelectItem>
                          {locations.map((loc) => (
                            <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FilterSection>
                  )}

                  <FilterSection zone="search" desktopOnly>
                    <form onSubmit={handleSearch} className="w-full md:w-auto">
                      <SearchInput  
                        placeholder={t("shipments.search") || "Search tracking or customer..."}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}  className="w-full h-10 md:h-9"  containerClassName="w-full md:w-[240px]" />
                    </form>
                  </FilterSection>
                </FilterContainer>
              </MobileFiltersDrawer>

            </div>
          </div>
        </StickyHeader>

        <div className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto",
          viewType === "kanban" ? "py-4 md:py-6" : "p-4 md:p-6 overflow-x-hidden"
        )}>
              {!currentSite || isLoading ? (
                <ShipmentsTableSkeleton />
              ) : error ? (
                <div className="p-6 text-center text-red-500">
                  Failed to load shipments. {error.message}
                </div>
              ) : viewType === "kanban" ? (
                data?.data && data.data.length > 0 ? (
                  <KanbanView
                    onGroupMove={canMove ? async (row, field, target) => {
                      if (row.site_id !== currentSite.id || row.metadata?.marketplace) throw new Error('Shipment is not editable')
                      const result = field === 'assignee' ? await assignShipmentCourier(currentSite.id, row.id, target, row.updated_at) :
                        await updateShipmentTracking(currentSite.id, row.id, { carrier: target ?? '' }, row.updated_at)
                      if (result.error || !result.data) throw new Error('Could not update shipment')
                      await mutate()
                    } : undefined}
                    shipments={data.data}
                    siteId={currentSite?.id}
                    onUpdateShipmentStatus={handleUpdateShipmentStatus} />
                ) : (
                  <EmptyCard fill
                    icon={<Send className="h-6 w-6 text-muted-foreground" />}
                    title={t(filtered ? "shipments.empty.filteredTitle" : "shipments.empty.title")}
                    description={t(filtered ? "shipments.empty.filteredDescription" : "shipments.empty.description")} />
                )
              ) : (
                <ShipmentsTable
                  shipments={data?.data || []}
                  page={page}
                  pageSize={pageSize}
                  totalCount={data?.count ?? 0}
                  filtered={filtered}
                  onPageChange={setPage}
                  onShipmentClick={(shipment) => navigateToShipment({ shipmentId: shipment.id, router, origin: { siteId: currentSite?.id, rows: data?.data || [] } })} />
              )}
        </div>
      </Tabs>
    </div>
  )
}
