"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { previewWindow } from '@/app/workspace-preview/types'
import { emptyFromCount } from "@/lib/navigation/list-state"
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import React, { useState, useEffect } from "react"
import useSWR from "swr"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { type OrderWithRelations } from "./types"
import { useOrdersData } from "./hooks/use-orders-data"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SearchInput } from "@/app/components/ui/search-input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectIconTrigger } from "@/app/components/ui/select"
import { MapPin, LayoutGrid, Clock, CheckCircle2, Ban, PlayCircle } from "@/app/components/ui/icons"
import { ToolbarDateRangePicker } from "@/app/components/ui/toolbar-date-range-picker"
import { useRouter , useSearchParams} from "next/navigation"
import { ViewSelector } from "@/app/components/view-selector"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { OrdersKanban, OrdersKanbanSkeleton } from "./components/OrdersKanban"
import { OrdersTable, OrdersTableSkeleton } from "./components/OrdersTable"
import { useOrdersRealtime } from "./hooks/useOrdersRealtime"
import { usePrinterRealtime } from "@/lib/printer/hooks/use-printer-realtime"
import { usePrinterSettings } from "@/lib/printer/hooks/use-printer"
import { ticketBrandFromSite } from "@/lib/printer"
import { listLocations } from "@/app/inventory/actions"
import { toast } from "sonner"
import { navigateToOrder } from "@/lib/navigation/navigation-helpers"
import { PrinterSyncBadge } from "@/app/components/printer/PrinterSyncBadge"
import { cn } from "@/lib/utils"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { ordersDateRangeStorageKey } from "@/app/orders/date-range-cache"
import { usePersistentDateRange } from "@/app/hooks/use-persistent-date-range"
import { getDateFnsLocale } from "@/app/lib/date-fns-locale"
import type { DateRangeSelection } from "@/lib/dates/date-range-presets"
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog"
import { usePermissions } from "@/app/context/PermissionContext"
import { useOrderPrinting } from "@/app/orders/hooks/use-order-printing"
import { useDebounce } from "use-debounce"
import { marketplaceMetadata } from "@/lib/marketplace/presentation"

export default function OrdersPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { currentSite, isLoading: isSiteLoading } = useSite()
  const { t, locale } = useLocalization()
  const { can } = usePermissions()
  const router = useRouter()
  const { printingKey, printOrder } = useOrderPrinting({
    siteId: currentSite?.id,
    site: currentSite,
  })
  
  const [pagination, setPagination] = useState({ scope: "", page: 1 })
  const pageSize = 50
  const [searchQuery, setSearchQuery] = useState("")
  const [debouncedSearchQuery] = useDebounce(searchQuery, 300)
  const [statusFilter, setStatusFilter] = useState('all')
  const [locationFilter, setLocationFilter] = useState('all')
  const [viewType, setViewType] = useMobileView("kanban")
  const [orderToCancel, setOrderToCancel] =
    useState<OrderWithRelations | null>(null)
  
  const { dateRange, setDateRange, isDateRangeReady } = usePersistentDateRange(
    currentSite?.id ? ordersDateRangeStorageKey(currentSite.id) : null,
    getDateFnsLocale(locale),
  )

  const pageScope = `${currentSite?.id}:${dateRange?.startDate.getTime()}:${dateRange?.endDate.getTime()}:${dateRange?.preset}`
  if (pagination.scope !== pageScope) setPagination({ scope: pageScope, page: 1 })
  const page = pagination.scope === pageScope ? pagination.page : 1
  const setPage = (nextPage: number) => setPagination({ scope: pageScope, page: nextPage })

  const handleDateRangeChange = (startDate: Date, endDate: Date, preset: DateRangeSelection) => {
    setDateRange({ startDate, endDate, preset })
    setPage(1)
  }

  const handleDateRangeClear = () => {
    setDateRange(null)
    setPage(1)
  }
  const clearDateRangeLabel =
    t("clear") === "clear" ? "Clear date range" : t("clear")

  const { data: locationsData } = useSWR(
    currentSite?.id && !isSiteLoading ? ['locations', currentSite.id] : null,
    () => listLocations(currentSite!.id)
  )
  const locations = locationsData?.data || []

  const { data, error, isLoading, mutate, changeStatus } = useOrdersData(
    currentSite?.id && !isSiteLoading && isDateRangeReady
      ? {
          siteId: currentSite.id,
          page,
          pageSize,
          q: debouncedSearchQuery,
          status: statusFilter,
          locationId: locationFilter,
          startDate: dateRange?.startDate.toISOString(),
          endDate: dateRange?.endDate.toISOString(),
          sort: sortBy
        }
      : null,
  )
  const isOrdersPending = !currentSite || isSiteLoading || !isDateRangeReady || isLoading

  useOrdersRealtime(isSiteLoading ? undefined : currentSite?.id, () => {
    return mutate()
  })
  const printerSettings = usePrinterSettings()
  usePrinterRealtime(currentSite?.id, printerSettings, ticketBrandFromSite(currentSite))

  const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
    if (!currentSite?.id) return false;
    if (!can("update") || marketplaceMetadata(data?.data.find((order) => order.id === orderId)?.metadata)) {
      toast.error("Use the permitted provider actions for marketplace orders.")
      return false
    }
    
    try {
      await changeStatus(orderId, newStatus)
      toast.success(t('orders.success.statusUpdated') || "Order status updated")
      return true
    } catch (error) {
      console.error("Error updating order status:", error)
      toast.error(error instanceof Error ? error.message : t('orders.error.updateFailed') || "Failed to update order status")
      return false
    }
  }

  const openPosAction = (
    order: OrderWithRelations,
    action: "pay" | "split",
  ) => {
    const params = new URLSearchParams({ orderId: order.id, action })
    router.push(`/pos?${params.toString()}`)
  }

  useEffect(() => {
    const event = new CustomEvent('breadcrumb:update', {
      detail: {
        title: t('layout.sidebar.orders') || 'Orders'
      }
    });
    window.dispatchEvent(event);
  }, [t]);

  useEffect(() => {
    const handleCreate = () => {
      router.push('/pos');
    }
    window.addEventListener('orders:create', handleCreate)
    return () => window.removeEventListener('orders:create', handleCreate)
  }, [router]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    mutate()
  }

  const filtered = !!dateRange || !!debouncedSearchQuery.trim() || !!searchQuery.trim() || statusFilter !== "all" || locationFilter !== "all"
  const renderOrdersTable = () => {
    if (isOrdersPending) return <OrdersTableSkeleton />
    if (error) return <div className="p-4 text-center text-sm text-red-500">{error.message}</div>
    return (
      <OrdersTable
        orders={data?.data || []}
        page={page}
        pageSize={pageSize}
        totalCount={data?.count ?? 0}
        filtered={filtered || page > 1}
        onPageChange={setPage}
        onOrderClick={(order) => navigateToOrder({ orderId: order.id, orderNumber: order.order_number, router, origin: { siteId: currentSite?.id, rows: data?.data || [] } })}
        onPay={(order) => openPosAction(order, "pay")}
        onSplit={(order) => openPosAction(order, "split")}
        onPrintFull={(order) => printOrder(order, "full")}
        onPrintDelta={(order) => printOrder(order, "delta")}
        onCancel={setOrderToCancel}
        canCancel={can("update")}
        printingKey={printingKey}
      />
    )
  }

  const previewContent = usePreviewHandoff('orders', isOrdersPending &&
    !error && page === 1 && !searchQuery && !debouncedSearchQuery &&
    statusFilter === 'all' && locationFilter === 'all' && sortBy === 'newest', {
    windowKey: isDateRangeReady ? previewWindow(dateRange?.startDate.toISOString(), dateRange?.endDate.toISOString()) : undefined,
  })
  if (previewContent) return previewContent

  return (
    <div className="workspace-collection flex w-full min-w-0 flex-1 flex-col bg-muted/30">
      <TopBarListState empty={isOrdersPending || error ? undefined : emptyFromCount(data?.count, !dateRange && !debouncedSearchQuery && !searchQuery && statusFilter === "all" && locationFilter === "all")} />
      <Tabs value={statusFilter} onValueChange={(val) => { setStatusFilter(val); setPage(1); }} className="w-full h-full min-h-0 flex flex-col flex-1">
        <StickyHeader className="border-b min-h-[var(--workspace-header-height)] bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="w-full pt-0">
            <div className="flex items-center justify-between w-full">
              <MobileFiltersDrawer triggerText={t('common.search') || "Search"} results={searchQuery ? renderOrdersTable() : null}
                controls={<>
                  <ToolbarDateRangePicker
                    className="hidden md:flex"
                    clearLabel={clearDateRangeLabel}
                    onClear={dateRange ? handleDateRangeClear : undefined}
                    onRangeChange={handleDateRangeChange}
                    rangePreset={dateRange?.preset}
                    disabled={!isDateRangeReady}
                    initialStartDate={dateRange?.startDate}
                    initialEndDate={dateRange?.endDate}
                  />

                  <PrinterSyncBadge module="orders" />

                  <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
                  <ViewSelector currentView={viewType} onViewChange={setViewType} />
                </>}
              >
                <FilterContainer>
                  <FilterSection zone="search" mobileOnly>
                    <form onSubmit={handleSearch}>
                      <SearchInput  placeholder={t('orders.search') || "Search order number..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                    </form>
                  </FilterSection>
                    
                    <FilterSection zone="tabs" title={t('common.status') || 'Status'} className={cn(searchQuery && "max-md:hidden")}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                        <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('orders.tabs.all') || "All Orders"}>
                          <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                          <span className="tab-label">{t('orders.tabs.all') || 'All Orders'}</span>
                        </TabsTrigger>
                      <TabsTrigger value="pending" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('orders.tabs.pending') || "Pending Orders"}>
                        <Clock size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('orders.tabs.pendingTitle') || 'Pending'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="in_progress" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('orders.tabs.inProgress') || "Orders in Progress"}>
                        <PlayCircle size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('orders.tabs.inProgressTitle') || 'In Progress'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="completed" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('orders.tabs.completed') || "Completed Orders"}>
                        <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('orders.tabs.completedTitle') || 'Completed'}</span>
                      </TabsTrigger>
                      <TabsTrigger value="cancelled" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t('orders.tabs.cancelled') || "Cancelled Orders"}>
                        <Ban size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t('orders.tabs.cancelledTitle') || 'Cancelled'}</span>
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
                          <SelectItem value="all">{t('common.allLocations') || 'All Locations'}</SelectItem>
                          {locations.map((loc) => (
                            <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FilterSection>
                  )}

                  <FilterSection mobileOnly className={cn(searchQuery && "hidden")} title={t('common.dateRange') || 'Date Range'}>
                    <ToolbarDateRangePicker
                      clearLabel={clearDateRangeLabel}
                      onClear={dateRange ? handleDateRangeClear : undefined}
                      onRangeChange={handleDateRangeChange}
                      rangePreset={dateRange?.preset}
                      disabled={!isDateRangeReady}
                      initialStartDate={dateRange?.startDate}
                      initialEndDate={dateRange?.endDate}
                    />
                  </FilterSection>

                  <FilterSection zone="search" desktopOnly>
                    <form onSubmit={handleSearch}>
                      <SearchInput  placeholder={t('orders.search') || "Search order number..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}    className="w-full bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"  containerClassName="w-64" />
                    </form>
                  </FilterSection>
                </FilterContainer>
              </MobileFiltersDrawer>


            </div>
          </div>
        </StickyHeader>

        <div className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-muted/30",
          viewType === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8 space-y-4 overflow-x-hidden"
        )}>
          {viewType === "kanban" ? (
            <div className="flex w-full min-w-0 flex-1 flex-col">
              {isOrdersPending ? (
                <OrdersKanbanSkeleton />
              ) : error ? (
                <div className="p-6 text-center text-red-500">
                  Failed to load orders. {error.message}
                </div>
              ) : data?.data?.length ? (
                <OrdersKanban
                  orders={data?.data || []}
                  onOrderClick={(order, rows) => navigateToOrder({ orderId: order.id, orderNumber: order.order_number, router, origin: { siteId: currentSite?.id, rows: rows || [] } })}
                  onUpdateOrderStatus={handleUpdateOrderStatus}
                  onPay={(order) => openPosAction(order, "pay")}
                  onSplit={(order) => openPosAction(order, "split")}
                  onPrintFull={(order) => printOrder(order, "full")}
                  onPrintDelta={(order) => printOrder(order, "delta")}
                  onCancel={setOrderToCancel}
                  canCancel={can("update")}
                  printingKey={printingKey} />
              ) : <div className="flex flex-1 flex-col px-4 md:px-8">{renderOrdersTable()}</div>}
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              {isOrdersPending ? (
                <OrdersTableSkeleton />
              ) : error ? (
                <div className="p-6 text-center text-red-500">
                  Failed to load orders. {error.message}
                </div>
              ) : (
                <OrdersTable
                  orders={data?.data || []}
                  page={page}
                  pageSize={pageSize}
                  totalCount={data?.count ?? 0}
                  filtered={filtered || page > 1}
                  onPageChange={setPage}
                  onOrderClick={(order) => navigateToOrder({ orderId: order.id, orderNumber: order.order_number, router, origin: { siteId: currentSite?.id, rows: data?.data || [] } })}
                  onPay={(order) => openPosAction(order, "pay")}
                  onSplit={(order) => openPosAction(order, "split")}
                  onPrintFull={(order) => printOrder(order, "full")}
                  onPrintDelta={(order) => printOrder(order, "delta")}
                  onCancel={setOrderToCancel}
                  canCancel={can("update")}
                  printingKey={printingKey} />
              )}
            </div>
          )}
        </div>
      </Tabs>
      <ConfirmDialog
        open={Boolean(orderToCancel)}
        onOpenChange={(open) => {
          if (!open) setOrderToCancel(null)
        }}
        title="Cancel order?"
        description="This cancels the order and its items. Unpaid linked sales may also be cancelled; completed shipments and captured payments are not reversed."
        confirmLabel="Cancel order"
        variant="destructive"
        dataPermission="update"
        onConfirm={async () => {
          if (!orderToCancel) return
          const updated = await handleUpdateOrderStatus(
            orderToCancel.id,
            "cancelled",
          )
          if (!updated) throw new Error("Order cancellation failed")
          setOrderToCancel(null)
        }}
      />
    </div>
  )
}
