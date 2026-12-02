"use client"

import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { ToolbarDateRangePicker } from "@/app/components/ui/toolbar-date-range-picker"

import React, { useEffect, useMemo, useState, useCallback, Suspense } from "react"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useSite } from "@/app/context/SiteContext"
import useSWR from "swr"
import { getReservations } from "./actions"
import { getCalendarBlocks } from "./calendar-blocks-actions"
import { ReservationsList } from "./components/ReservationsList"
import { Calendar as CalendarIcon, CalendarDays, List, Clock, Ban, Users } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group"
import { ReservationsByDateList } from "./components/ReservationsByDateList"
import { SchedulesList } from "./components/SchedulesList"
import { ReservationCalendar } from "./components/ReservationCalendar"
import { ReservationsTableSkeleton } from "./components/reservation-table"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { SearchInput } from "@/app/components/ui/search-input"
import { reservationResourceLabel } from "@/app/visits/visit-helpers"
import { CreateReservationDialog } from "./components/CreateReservationDialog"
import { ReservationPaymentDialog } from "./components/ReservationPaymentDialog"
import { CreateCalendarBlockDialog } from "./components/CreateCalendarBlockDialog"
import { reservationCanEdit, sortReservations, type ReservationSortBy } from "./reservation-helpers"
import type { CalendarTimeSlot } from "./components/reservation-calendar-hour-select"
import type { CalendarBlock, Reservation } from "@/app/types"
import { Select, SelectContent, SelectItem, SelectIconTrigger } from "@/app/components/ui/select"
import { filterCalendarBlocks } from "./calendar-block-helpers"
import { assignableSiteMembers } from "@/lib/auth/assignable-site-members"
import { calendarSelectedDate, calendarReadWindow, listReadWindow, MAX_RESERVATION_RANGE_DAYS, selectedListReadWindow } from "./read-window"
import type { CalendarViewMode } from "./components/reservation-calendar-utils"
import type { DateRangeSelection } from "@/lib/dates/date-range-presets"
import ReservationsLoading from "./loading"

const reservationTabs = [
  { value: "calendar", icon: CalendarDays, label: "reservations.tabs.byDate", fallback: "By Date" },
  { value: "service", icon: List, label: "reservations.tabs.byService", fallback: "By Service" },
  { value: "schedules", icon: Clock, label: "reservations.tabs.schedules", fallback: "Schedules" },
  { value: "cancelled", icon: Ban, label: "reservations.tabs.cancelled", fallback: "Cancelled" },
] as const

function ReservationsPageContent() {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const viewModeParam = searchParams.get("viewMode")
  const viewMode = reservationTabs.find(tab => tab.value === viewModeParam)?.value ?? "calendar"
  const isCancelledView = viewMode === "cancelled"
  const isScheduleView = viewMode === "schedules"
  const showCalendar = !isCancelledView && !isScheduleView && searchParams.get("viewType") === "calendar"

  const setViewMode = useCallback((mode: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set("viewMode", mode)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }, [searchParams, pathname, router])

  const setViewType = useCallback((type: "list" | "calendar") => {
    const params = new URLSearchParams(searchParams.toString())
    params.set("viewType", type)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }, [searchParams, pathname, router])

  const [searchQuery, setSearchQuery] = useState("")
  const [selectedMember, setSelectedMember] = useState<string>("all")
  const [sortBy, setSortBy] = useState<ReservationSortBy>("newest")
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingReservation, setEditingReservation] = useState<Reservation | null>(null)
  const [payingReservation, setPayingReservation] = useState<Reservation | null>(null)
  const [createSlot, setCreateSlot] = useState<CalendarTimeSlot | null>(null)
  const [isBlockFormOpen, setIsBlockFormOpen] = useState(false)
  const [editingBlock, setEditingBlock] = useState<CalendarBlock | null>(null)

  // The calendar already owns URL navigation. Derive the same displayed range here,
  // including the adjacent month cells, so navigation always changes the read key.
  const dateParam = searchParams.get("date")
  const calViewParam = searchParams.get("calView")
  const selectedDate = useMemo(() => calendarSelectedDate(dateParam), [dateParam])
  const calendarMode = (["day", "week", "month", "year"].includes(calViewParam || "") ? calViewParam : "month") as CalendarViewMode
  const [period, setPeriod] = useState<{ start: Date; end: Date; preset: DateRangeSelection } | null>(null)
  const defaultPeriod = useMemo(() => {
    const { start, end } = listReadWindow(selectedDate)
    return { start: new Date(start), end: new Date(Date.parse(end) - 1), preset: "custom" as const }
  }, [selectedDate])
  const listPeriod = period ?? defaultPeriod
  const readWindow = useMemo(() => showCalendar
    ? calendarReadWindow(selectedDate, calendarMode)
    : selectedListReadWindow(listPeriod.start, listPeriod.end), [selectedDate, calendarMode, showCalendar, listPeriod])
  const showListPeriod = !showCalendar && !isScheduleView
  const periodPickerProps = {
    clearLabel: t("orderLines.filters.clearDateRange") || "Clear date range",
    onClear: period ? () => setPeriod(null) : undefined,
    onRangeChange: (start: Date, end: Date, preset: DateRangeSelection) => setPeriod({ start, end, preset }),
    initialStartDate: listPeriod.start,
    initialEndDate: listPeriod.end,
    rangePreset: listPeriod.preset,
    maxRangeDays: MAX_RESERVATION_RANGE_DAYS,
  }

  const { data, error: reservationsError, isLoading, mutate } = useSWR(
    currentSite?.id && !isScheduleView ? ["reservations", currentSite.id, readWindow.start, readWindow.end] : null,
    async () => {
      const result = await getReservations(currentSite!.id, readWindow)
      if (result.error) throw new Error(result.error)
      return result
    }
  )

  const { data: blocksData, error: blocksError, isLoading: isLoadingBlocks, mutate: mutateBlocks } = useSWR(
    currentSite?.id && !isScheduleView && !isCancelledView ? ["calendar-blocks", currentSite.id, readWindow.start, readWindow.end] : null,
    async () => {
      const result = await getCalendarBlocks(currentSite!.id, readWindow)
      if (result.error) throw new Error(result.error)
      return result
    }
  )

  const { data: membersData } = useSWR(
    currentSite?.id ? ["site_members", currentSite.id] : null,
    async () => {
      const res = await fetch(`/api/site-members/${currentSite!.id}`)
      if (!res.ok) throw new Error("Failed to fetch members")
      return res.json()
    }
  )

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: {
        title: t("layout.sidebar.reservations") || t("reservations.title") || "Reservations",
        parent: null,
      },
    })
    window.dispatchEvent(event)
  }, [t])

  const openCreate = (slot?: CalendarTimeSlot | null) => {
    setEditingReservation(null)
    setCreateSlot(slot ?? null)
    setIsFormOpen(true)
  }

  const openEdit = (reservation: Reservation) => {
    if (!reservationCanEdit(reservation)) return
    setCreateSlot(null)
    setEditingReservation(reservation)
    setIsFormOpen(true)
  }

  const handleFormOpenChange = (open: boolean) => {
    setIsFormOpen(open)
    if (!open) {
      setEditingReservation(null)
      setCreateSlot(null)
    }
  }

  const refresh = () => {
    mutate()
    mutateBlocks()
  }

  const openCreateBlock = () => {
    setEditingBlock(null)
    setIsBlockFormOpen(true)
  }

  const openEditBlock = (block: CalendarBlock) => {
    setEditingBlock(block)
    setIsBlockFormOpen(true)
  }

  const handleBlockFormOpenChange = (open: boolean) => {
    setIsBlockFormOpen(open)
    if (!open) setEditingBlock(null)
  }

  useEffect(() => {
    const handleCreate = () => openCreate()
    window.addEventListener("reservations:create", handleCreate)
    return () => window.removeEventListener("reservations:create", handleCreate)
  }, [])

  const reservations = data?.data
  const filteredReservations = useMemo(() => {
    let filtered = (reservations ?? []).filter((r) => (r.status === "cancelled") === isCancelledView)
    if (selectedMember !== "all") {
      filtered = filtered.filter((r) => r.assignee_user_id === selectedMember)
    }

    const query = searchQuery.trim().toLowerCase()
    if (query) {
      filtered = filtered.filter((reservation) => {
        const service = reservationResourceLabel({
          resource_type: reservation.resource_type,
          catalog_item: reservation.catalog_item,
          location: reservation.location,
        })
        const haystack = [
          reservation.lead?.name,
          reservation.lead?.email,
          reservation.buyer_profile?.name,
          service,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        return haystack.includes(query)
      })
    }

    return sortReservations(filtered, sortBy)
  }, [reservations, searchQuery, selectedMember, sortBy, isCancelledView])

  const calendarBlocks = filterCalendarBlocks(blocksData?.data || [], {
    query: searchQuery,
    selectedMember,
    statusFilter: isCancelledView ? "cancelled" : "active",
  })
  const blockTimeLabel = t("reservations.blocks.blockTime") || "Block Time"
  const listPageScope = JSON.stringify([currentSite?.id, viewMode, readWindow.start, readWindow.end, searchQuery.trim().toLowerCase(), selectedMember, sortBy])

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 h-[calc(100vh-var(--topbar-height,64px))] bg-muted/30">
      <StickyHeader>
        <div className="w-full pt-0 flex items-center justify-between">
          <div className="flex items-center justify-between gap-2 w-full">
            <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
              mobileActionsBeforeDrawer
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex items-center gap-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={openCreateBlock}
                  aria-label={blockTimeLabel}
                  title={blockTimeLabel}
                >
                  <Ban className="h-4 w-4" aria-hidden />
                  <span className="hidden sm:inline">{blockTimeLabel}</span>
                </Button>
              }
              controls={<>
                  {showListPeriod && <ToolbarDateRangePicker className="hidden md:flex" {...periodPickerProps} />}
                  <Select value={selectedMember} onValueChange={setSelectedMember}>
                    <SelectIconTrigger label={t("reservations.filter.allMembers") || "Filter by team member"}
                      tooltipLabel={assignableSiteMembers(membersData?.members || []).find(member => member.user_id === selectedMember)?.name || t("reservations.filter.allMembers")}>
                      <Users className="h-4 w-4" aria-hidden />
                    </SelectIconTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("reservations.filter.allMembers") || "All Members"}</SelectItem>
                      {assignableSiteMembers(membersData?.members || []).map(m => (
                        <SelectItem key={m.user_id} value={m.user_id}>
                          {m.name || m.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                {!showCalendar && !isScheduleView && (
                  <SortDropdown sortBy={sortBy} setSortBy={setSortBy} options={[
                    { value: "newest", label: t("reservations.sort.newest") || "Newest First" },
                    { value: "oldest", label: t("reservations.sort.oldest") || "Oldest First" }
                  ]} />
                )}

                {!isScheduleView && !isCancelledView && (
                  <ToggleGroup
                    type="single"
                    value={showCalendar ? "calendar" : "list"}
                    onValueChange={(value) => {
                      if (value === "list" || value === "calendar") setViewType(value)
                    }}
                  >
                    <ToggleGroupItem value="list" className="h-7 px-2" aria-label={t("reservations.view.list")}>
                      <List className="h-4 w-4" />
                    </ToggleGroupItem>
                    <ToggleGroupItem value="calendar" className="h-7 px-2" aria-label={t("reservations.view.calendar")}>
                      <CalendarIcon className="h-4 w-4" />
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}
              </>}
            >
              <FilterContainer>
                <FilterSection zone="search" mobileOnly>
                  <SearchInput  placeholder={t("reservations.search.placeholder") || "Search reservations..."} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} alwaysExpanded={true}    className="w-full h-10 md:h-9"  containerClassName="w-full" />
                </FilterSection>
                <FilterSection zone="tabs" title={t('common.view') || 'View'}>
                  <Tabs value={viewMode} onValueChange={setViewMode}>
                    <TabsList aria-label={t('common.view') || 'View'} className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      {reservationTabs.map(({ value, icon: Icon, label, fallback }) => (
                        <TabsTrigger key={value} value={value} className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                          <Icon className="shrink-0 h-4 w-4 md:hidden" aria-hidden />
                          <span>{t(label) || fallback}</span>
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </FilterSection>

                {showListPeriod && (
                  <FilterSection mobileOnly title={t("common.dateRange") || "Date Range"}>
                    <ToolbarDateRangePicker {...periodPickerProps} />
                  </FilterSection>
                )}

                <FilterSection zone="search" desktopOnly>
                  <SearchInput  placeholder={t("reservations.search.placeholder") || "Search reservations..."} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)}    className="w-full"  containerClassName="w-64" />
                </FilterSection>
              </FilterContainer>
            </MobileFiltersDrawer>
          </div>
        </div>
      </StickyHeader>

      <div
        className={
          showCalendar
            ? "p-4 md:p-6 lg:p-8 flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col"
            : "p-4 md:p-6 lg:p-8 flex-1 min-h-0 min-w-0 overflow-auto"
        }
      >
        {!isScheduleView && (reservationsError || blocksError) ? (
          <div role="alert" className="rounded border bg-card p-4">
            <p>{reservationsError?.message || blocksError?.message || "Calendar data could not be loaded."}</p>
            <Button variant="outline" onClick={refresh}>Retry</Button>
          </div>
        ) : !currentSite || isLoading || isLoadingBlocks ? (
          <ReservationsTableSkeleton />
        ) : isScheduleView ? (
          <div className="bg-card rounded-xl shadow-sm border border-border overflow-hidden">
            <SchedulesList siteId={currentSite.id} />
          </div>
        ) : showCalendar ? (
          <div className="bg-card rounded-xl shadow-sm border border-border overflow-hidden min-h-0 min-w-0 h-full flex flex-col">
            <ReservationCalendar
              reservations={filteredReservations}
              blocks={calendarBlocks}
              viewMode={viewMode}
              onReservationClick={openEdit}
              onBlockClick={openEditBlock}
              onCreateSlot={openCreate} />
          </div>
        ) : viewMode === "service" ? (
          <ReservationsList
            pageScope={listPageScope}
            reservations={filteredReservations}
            blocks={calendarBlocks}
            sortBy={sortBy}
            siteId={currentSite.id}
            onUpdate={refresh}
            onEdit={openEdit}
            onEditBlock={openEditBlock}
            onRegisterPayment={setPayingReservation} />
        ) : (
          <ReservationsByDateList
            pageScope={listPageScope}
            reservations={filteredReservations}
            blocks={calendarBlocks}
            sortBy={sortBy}
            siteId={currentSite.id}
            onUpdate={refresh}
            onEdit={openEdit}
            onEditBlock={openEditBlock}
            onRegisterPayment={setPayingReservation} />
        )}
      </div>
      <CreateReservationDialog
        open={isFormOpen}
        reservation={editingReservation}
        initialSlot={createSlot}
        onOpenChange={handleFormOpenChange}
        onSuccess={refresh}
        onRegisterPayment={(reservation) => {
          handleFormOpenChange(false)
          setPayingReservation(reservation)
        }} />
      <ReservationPaymentDialog
        reservation={payingReservation}
        siteId={currentSite?.id || ""}
        open={Boolean(payingReservation)}
        onOpenChange={(open) => {
          if (!open) setPayingReservation(null)
        }}
        onSuccess={refresh} />
      <CreateCalendarBlockDialog
        open={isBlockFormOpen}
        block={editingBlock}
        onOpenChange={handleBlockFormOpenChange}
        onSuccess={refresh} />
    </div>
  )
}

export default function ReservationsPage() {
  return (
    <Suspense fallback={<ReservationsLoading />}>
      <ReservationsPageContent />
    </Suspense>
  )
}
