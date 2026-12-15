"use client"

import { emptyFromCount } from "@/lib/navigation/list-state"
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { detailViewHref } from "@/lib/navigation/detail-view-navigation"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"

import React, { useState, useEffect } from "react"
import useSWR from "swr"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { listExpenses, deleteExpense } from "./actions"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Megaphone, MapPin, LayoutGrid, CreditCard } from "@/app/components/ui/icons"
import { CreateExpenseDialog } from "./components/CreateExpenseDialog"
import { ExpensesTable, ExpensesTableSkeleton, ExpenseRow } from "./components/ExpensesTable"
import { toast } from "sonner"
import { Select, SelectContent, SelectItem, SelectIconTrigger } from "@/app/components/ui/select"
import { createClient } from "@/lib/supabase/client"
import { getActiveExpenseAccounts } from "@/app/accounting/chart"
import { AccountingAccount } from "@/app/types"
import { upsertPolizaForExpense, removePolizaForSource } from "@/app/accounting/ensure"
import { useRouter, useSearchParams } from "next/navigation"

export default function TransactionsPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { currentSite } = useSite()
  const { t } = useLocalization()
  const router = useRouter()

  const [page, setPage] = useState(1)
  const pageSize = 50
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [campaignFilter, setCampaignFilter] = useState("all")
  const [locationFilter, setLocationFilter] = useState("all")
  const [campaigns, setCampaigns] = useState<{ id: string; title: string }[]>([])
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([])
  const [expenseAccounts, setExpenseAccounts] = useState<AccountingAccount[]>([])
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [expenseToEdit, setExpenseToEdit] = useState<ExpenseRow | null>(null)

  const categoryLabels = Object.fromEntries(
    expenseAccounts.map((a) => [a.key || a.code, a.label])
  )

  useEffect(() => {
    async function loadFilters() {
      if (!currentSite?.id) return
      const supabase = createClient()

      const { data: campaignData } = await supabase
        .from("campaigns")
        .select("id, title")
        .eq("site_id", currentSite.id)
        .order("title")

      if (campaignData) setCampaigns(campaignData)

      const { data: locationData } = await supabase
        .from("locations")
        .select("id, name")
        .eq("site_id", currentSite.id)
        .order("name")

      if (locationData) setLocations(locationData)

      const accounts = await getActiveExpenseAccounts(currentSite.id)
      setExpenseAccounts(accounts)
    }
    loadFilters()
  }, [currentSite?.id])

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: { title: t("layout.sidebar.transactions") || "Expenses" },
    })
    window.dispatchEvent(event)
  }, [t])

  useEffect(() => {
    const handleCreateEvent = () => {
      setExpenseToEdit(null)
      setIsDialogOpen(true)
    }
    window.addEventListener("transactions:create", handleCreateEvent)
    return () => window.removeEventListener("transactions:create", handleCreateEvent)
  }, [])

  const fetcher = async (params: Parameters<typeof listExpenses>[0]) => {
    const res = await listExpenses(params)
    if (res.error) throw new Error(res.error)
    return res
  }

  const { data, error, isLoading, mutate } = useSWR(
    currentSite?.id
      ? { siteId: currentSite.id, page, pageSize, category: categoryFilter, campaignId: campaignFilter, locationId: locationFilter, sort: sortBy }
      : null,
    fetcher
  )

  useEffect(() => {
    if (!currentSite?.id) return
    const supabase = createClient()
    let timer: ReturnType<typeof setTimeout> | null = null
    let inFlight = false
    let queued = false

    const refresh = async () => {
      if (document.visibilityState === "hidden" || !navigator.onLine) {
        queued = true
        return
      }
      if (inFlight) {
        queued = true
        return
      }
      inFlight = true
      queued = false
      try {
        await mutate()
      } finally {
        inFlight = false
        if (queued) schedule()
      }
    }
    const schedule = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void refresh(), 300)
    }
    const channel = supabase
      .channel(`transactions-${currentSite.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "transactions",
          filter: `site_id=eq.${currentSite.id}`,
        },
        schedule
      )
      .subscribe()
    const resume = () => {
      if (document.visibilityState === "visible" && navigator.onLine) schedule()
    }
    document.addEventListener("visibilitychange", resume)
    window.addEventListener("online", resume)

    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener("visibilitychange", resume)
      window.removeEventListener("online", resume)
      void supabase.removeChannel(channel)
    }
  }, [currentSite?.id, mutate])

  const handleEdit = (expense: ExpenseRow) => {
    setExpenseToEdit(expense)
    setIsDialogOpen(true)
  }

  const handleDelete = async (id: string) => {
    if (!currentSite?.id) return
    if (confirm(t("expenses.confirmDelete") || "Are you sure you want to delete this expense?")) {
      const res = await deleteExpense(id, currentSite.id)
      if (res.error) {
        toast.error(res.error)
      } else {
        toast.success(t("expenses.success.deleted") || "Expense deleted successfully")
        mutate()
      }
    }
  }

  const handlePublish = async (expense: ExpenseRow) => {
    if (!currentSite?.id) return
    if ((expense.amount || 0) <= 0) {
      toast.error(t("expenses.error.publishAmount") || "Amount must be greater than zero to publish")
      return
    }
    try {
      await upsertPolizaForExpense(expense.id, currentSite.id)
      toast.success(t("expenses.success.published") || "Expense published to journal")
      mutate()
    } catch (e: unknown) {
      toast.error((e instanceof Error ? e.message : "") || (t("expenses.error.publish") || "Failed to publish"))
    }
  }

  const handleUnpublish = async (expense: ExpenseRow) => {
    if (!currentSite?.id) return
    try {
      await removePolizaForSource("expense", expense.id)
      toast.success(t("expenses.success.unpublished") || "Expense unpublished")
      mutate()
    } catch (e: unknown) {
      toast.error((e instanceof Error ? e.message : "") || (t("expenses.error.unpublish") || "Failed to unpublish"))
    }
  }

  if (!currentSite) {
    return (
      <div className="workspace-collection flex flex-1 flex-col px-6 pt-6">
        <EmptyCard fill
          icon={<CreditCard size={40} className="text-muted-foreground" />}
          title={t("expenses.empty.selectSite") || "Select a project"}
          description={t("expenses.empty.selectSiteDesc") || "Please select a project to view its expenses."} />
      </div>
    )
  }

  return (
    <div className="workspace-collection flex flex-1 flex-col bg-muted/30">
      <TopBarListState empty={isLoading || error ? undefined : emptyFromCount(data?.count, categoryFilter === "all" && campaignFilter === "all" && locationFilter === "all")} />
      <StickyHeader>
        <div className="w-full pt-0">
          <div className="flex items-center justify-between gap-2 w-full">
            <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
              controls={<>
                <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
              </>}
            >
              <FilterContainer>
                <FilterSection zone="tabs" title={t('common.category') || 'Categoría'}>
                  <Tabs value={categoryFilter} onValueChange={(val) => { setCategoryFilter(val); setPage(1); }}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5">
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("expenses.filters.all") || "All"}</span>
                      </TabsTrigger>
                      {expenseAccounts.slice(0, 4).map((acc) => (
                        <TabsTrigger
                          key={acc.key || acc.code}
                          value={acc.key || acc.code}
                          className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5"
                        >
                          <span className="tab-label">{acc.label}</span>
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </FilterSection>

                {locations.length > 1 && (
                  <FilterSection title={t('common.location') || 'Location'}> 
                      <Select value={locationFilter} onValueChange={(val) => { setLocationFilter(val); setPage(1); }}>
                      <SelectIconTrigger label={t("common.location")} tooltipLabel={locations.find(location => location.id === locationFilter)?.name || t("expenses.filters.allLocations")}>
                        <MapPin className="h-4 w-4" aria-hidden />
                      </SelectIconTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("expenses.filters.allLocations") || "All Locations"}</SelectItem>
                        {locations.map((loc) => (
                          <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FilterSection>
                )}

                <FilterSection className="flex-row items-center gap-2">
                  <Select value={campaignFilter} onValueChange={(val) => { setCampaignFilter(val); setPage(1); }}>
                    <SelectIconTrigger label={t("dashboard.filters.campaign")} tooltipLabel={campaigns.find(campaign => campaign.id === campaignFilter)?.title || t("expenses.filters.allCampaigns")}>
                      <Megaphone className="h-4 w-4" aria-hidden />
                    </SelectIconTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("expenses.filters.allCampaigns") || "All Campaigns"}</SelectItem>
                      {campaigns.map((c) => (
                        <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FilterSection>
              </FilterContainer>
            </MobileFiltersDrawer>
              

            </div>
          </div>
        </StickyHeader>

      <div className="flex flex-1 flex-col overflow-auto p-4 md:p-6">
        {isLoading ? (
          <ExpensesTableSkeleton />
        ) : error ? (
          <div className="p-6 text-center text-red-500">
            {t("expenses.error.load") || "Failed to load expenses."} {error.message}
          </div>
        ) : (
          <ExpensesTable
            expenses={data?.data || []}
            categoryLabels={categoryLabels}
            page={page}
            pageSize={pageSize}
            totalCount={data?.count ?? 0}
            filtered={categoryFilter !== "all" || campaignFilter !== "all" || locationFilter !== "all" || page > 1}
            onPageChange={setPage}
            onOpen={(id) => router.push(detailViewHref(currentSite?.id, "/transactions", id, data?.data || []))}
            onEdit={handleEdit}
            onDelete={handleDelete}
            onPublish={handlePublish}
            onUnpublish={handleUnpublish} />
        )}
      </div>

      <CreateExpenseDialog
        allowPayable
        siteId={currentSite.id}
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onSuccess={() => mutate()}
        expenseToEdit={expenseToEdit} />
    </div>
  )
}
