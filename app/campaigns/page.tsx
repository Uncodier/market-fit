"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useState } from "react"
import useSWR from "swr"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { EmptyState } from "@/app/components/ui/empty-state"
import { Target, Filter, LayoutGrid, PlayCircle, Clock, CheckCircle2 } from "@/app/components/ui/icons"
import { CalendarDateRangePicker } from "@/app/components/ui/date-range-picker"
import { ToolbarIconButton } from "@/app/components/ui/toolbar-icon-button"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { Button } from "@/app/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu"
import { SearchInput } from "@/app/components/ui/search-input"
import { ViewSelector, type ViewType } from "@/app/components/view-selector"
import { useCommandK } from "@/app/hooks/use-command-k"
import { useCampaignMobile } from "./use-campaign-mobile"
import { WorkspaceScreenFrame } from '@/app/workspace-preview/WorkspaceScreenFrame'
import { useSite } from "@/app/context/SiteContext"
import { getCampaigns } from "@/app/campaigns/actions/campaigns/read"
import type { FinancialCampaign as Campaign } from "./financials"
import { createClient } from "@/lib/supabase/client"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"
import { useRouter, useSearchParams } from "next/navigation"
import { navigateToCampaign } from "@/lib/navigation/navigation-helpers"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { CampaignsTable, CampaignsTableSkeleton } from "./components/CampaignsTable"
import { CampaignsKanban, CampaignsKanbanSkeleton } from "./components/CampaignsKanban"
import { useKanbanEditAccess } from '@/app/hooks/use-kanban-edit-access'
import { campaignRoi } from "./financials"
import { asCampaignList } from "./campaign-list"

type CampaignSort = 'due_date' | 'oldest' | 'newest' | 'budget' | 'roi'

export default function CampaignsPage() {
  const { t } = useLocalization()
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort: CampaignSort = urlSort === 'oldest' || urlSort === 'budget' || urlSort === 'roi' ? urlSort
    : urlSort === 'created_at' || urlSort === 'updated_at' || urlSort === 'newest' ? 'newest' : 'due_date'
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>(["high", "medium", "low"])
  const [sortBy, setSortBy] = useState<CampaignSort>(defaultSort)
  const [activeTab, setActiveTab] = useState("all")
  const mobile = useCampaignMobile()
  const [selectedView, setViewType] = useState<ViewType | null>(null)
  const viewType = selectedView ?? (mobile ? 'kanban' : 'table')
  const { currentSite, isLoading: isSiteLoading } = useSite()
  const canMove = useKanbanEditAccess(currentSite?.id)

  useCommandK()

  const { data: campaignsData, error: campaignsError, isLoading, mutate: reloadCampaigns } = useSWR(
    currentSite?.id ? ["campaigns", currentSite.id, "financials"] : null,
    async ([, siteId]) => {
      const response = await getCampaigns(siteId, true)
      if (response.error) throw new Error(response.error)
      return response.data || []
    },
    { revalidateOnMount: true, dedupingInterval: 0 }
  )

  const { data: requirements = [] } = useSWR(
    currentSite?.id && viewType === 'kanban' ? ["campaign-board-requirements", currentSite.id] : null,
    async ([, siteId]) => {
      const supabase = createClient()
      const { data, error } = await supabase
        .from("requirements")
        .select("id, title, description, status, priority, completion_status, campaign_requirements(campaign_id)")
        .eq("site_id", siteId)

      if (error) throw error
      return data || []
    }
  )

  const campaigns = asCampaignList(campaignsData)

  const getCampaignRoi = (campaign: Campaign) =>
    campaignRoi(campaign.revenue.actual, campaign.costs?.total ?? 0) ?? -Infinity

  const compareCampaigns = (campaignA: Campaign, campaignB: Campaign) => {
    const dateA = new Date(campaignA.createdAt).getTime()
    const dateB = new Date(campaignB.createdAt).getTime()

    if (sortBy === "oldest") return dateA - dateB
    if (sortBy === "newest") return dateB - dateA
    if (sortBy === "due_date") {
      return new Date(campaignA.dueDate).getTime() - new Date(campaignB.dueDate).getTime()
    }
    if (sortBy === "budget") {
      return (campaignB.budget?.allocated ?? 0) - (campaignA.budget?.allocated ?? 0)
    }
    if (sortBy === "roi") return getCampaignRoi(campaignB) - getCampaignRoi(campaignA)
    return 0
  }

  const matchesFilters = (campaign: Campaign) => {
    const campaignStatus = campaign.status || "active"
    if (activeTab !== "all" && campaignStatus !== activeTab) return false
    if (!selectedPriorities.includes(campaign.priority)) return false
    const query = searchQuery.trim().toLowerCase()
    if (!query) return true
    return (
      campaign.title?.toLowerCase().includes(query) ||
      campaign.description?.toLowerCase().includes(query)
    )
  }

  const filteredCampaigns = campaigns.filter(matchesFilters).sort(compareCampaigns)

  const handleCampaignClick = (campaign: Campaign) => {
    navigateToCampaign({
      campaignId: campaign.id,
      campaignName: campaign.title,
      router,
      origin: { siteId: currentSite?.id, rows: filteredCampaigns },
    })
  }

  const emptyKind = !campaigns.length ? 'initial' : searchQuery.trim() || selectedPriorities.length !== 3 || activeTab === 'all'
    ? 'filtered' : activeTab

  const previewContent = usePreviewHandoff('campaigns', isLoading &&
    !campaignsError && !searchQuery && activeTab === 'all' && selectedPriorities.length === 3 && sortBy === defaultSort)
  if (previewContent) return previewContent
  if (mobile === null || (!currentSite?.id && isSiteLoading)) return <WorkspaceScreenFrame screen="campaigns" />

  return (
    <div className="workspace-collection flex w-full min-w-0 flex-1 flex-col bg-muted/30">
      <TopBarListState empty={currentSite?.id && campaignsData && !isLoading && !campaignsError ? campaigns.length === 0 : undefined} />
      <StickyHeader>
        <div className="flex items-center justify-between w-full">
          <MobileFiltersDrawer triggerText={t('common.search') || "Search"}
              controls={<>
              <SortDropdown sortBy={sortBy} setSortBy={setSortBy} options={[
                { value: "due_date", label: "Due date" },
                { value: "oldest", label: "Oldest" },
                { value: "newest", label: "Newest" },
                { value: "budget", label: "Budget" },
                { value: "roi", label: "ROI" }
              ]} />
              <ViewSelector currentView={viewType} onViewChange={setViewType} />
            </>}
            >
              <FilterContainer>
                <FilterSection zone="search" mobileOnly>
                  <SearchInput data-command-k-input placeholder={t("campaigns.search.placeholder") || "Search campaigns..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} alwaysExpanded={true} className="w-full h-10 md:h-9" containerClassName="w-full" />
                </FilterSection>

                

                <FilterSection zone="tabs" title={t('common.status') || 'Estado'}>
                  <Tabs value={activeTab} onValueChange={setActiveTab}>
                    <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                      <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("campaigns.tabs.all") || "All Campaigns"}>
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("campaigns.tabs.all") || "All"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="active" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("campaigns.tabs.active") || "Active"}>
                        <PlayCircle size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("campaigns.tabs.active") || "Active"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="pending" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("campaigns.tabs.pending") || "Pending"}>
                        <Clock size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("campaigns.tabs.pending") || "Pending"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="draft" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("campaigns.tabs.draft") || "Drafts"}>
                        <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("campaigns.tabs.draft") || "Drafts"}</span>
                      </TabsTrigger>
                      <TabsTrigger value="completed" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("campaigns.tabs.completed") || "Completed"}>
                        <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                        <span className="tab-label">{t("campaigns.tabs.completed") || "Completed"}</span>
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </FilterSection>
                    
                    <FilterSection className="flex-col md:flex-row items-stretch md:items-center gap-2 md:gap-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <ToolbarIconButton variant="secondary" label={t("common.filters") || "Filters"} className="md:h-9 md:w-9">
                        <Filter className="h-4 w-4" aria-hidden />
                      </ToolbarIconButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-[200px]">
                      <DropdownMenuCheckboxItem
                        checked={selectedPriorities.length === 3}
                        onCheckedChange={(checked) => setSelectedPriorities(checked ? ["high", "medium", "low"] : [])}
                        className={selectedPriorities.length === 3 ? "bg-primary/10 font-medium" : ""}
                      >
                        {t("campaigns.filter.all") || "All Priorities"}
                      </DropdownMenuCheckboxItem>
                      {(["high", "medium", "low"] as const).map((priority) => (
                        <DropdownMenuCheckboxItem
                          key={priority}
                          checked={selectedPriorities.includes(priority)}
                          onCheckedChange={(checked) => {
                            setSelectedPriorities(
                              checked
                                ? [...selectedPriorities, priority]
                                : selectedPriorities.filter((value) => value !== priority)
                            )
                          }}
                          className={selectedPriorities.includes(priority) && selectedPriorities.length === 1 ? "bg-primary/10 font-medium" : ""}
                        >
                          {t(`campaigns.filter.${priority}`) || `${priority} Priority`}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <CalendarDateRangePicker iconOnly />
                </FilterSection>

                <FilterSection zone="search" desktopOnly>
                  <SearchInput data-command-k-input placeholder={t("campaigns.search.placeholder") || "Search campaigns..."} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full" containerClassName="w-full w-64" />
                </FilterSection>
              </FilterContainer>
            </MobileFiltersDrawer>


        </div>
      </StickyHeader>

      {isLoading ? (
        viewType === "table" ? (
          <div className="p-8 bg-muted/30 flex-1">
            <CampaignsTableSkeleton />
          </div>
        ) : (
          <CampaignsKanbanSkeleton />
        )
      ) : campaignsError ? (
        <div role="alert" className="space-y-3 p-6 text-sm"><p>{t('campaigns.error.fetch')}</p>
          <Button variant="outline" size="sm" onClick={() => void reloadCampaigns()}>{t('common.retry')}</Button>
        </div>
      ) : !currentSite?.id ? (
        <p role="status" className="p-6 text-sm text-muted-foreground">{t('noSiteSelected')}</p>
      ) : filteredCampaigns.length === 0 ? (
        <EmptyState variant="fancy" icon={<Target />} className="flex-1"
          title={t(`workspaceEmpty.campaigns.${emptyKind}.title`)}
          description={t(`workspaceEmpty.campaigns.${emptyKind}.description`)} />
      ) : (
        <div className={cn(
          "bg-muted/30 flex-1 min-w-0 overflow-y-auto",
          viewType === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8 space-y-4 overflow-x-hidden"
        )}>
          {viewType === "table" ? (
            <CampaignsTable campaigns={filteredCampaigns} onCampaignClick={handleCampaignClick} />
          ) : (
            <CampaignsKanban
              onGroupMove={currentSite && canMove ? async (id, field, target, revision) => {
                const { moveCampaignGroup } = await import('./actions/campaigns/move')
                await moveCampaignGroup(currentSite.id, id, field, target, revision)
                await reloadCampaigns()
              } : undefined}
              campaigns={filteredCampaigns}
              requirements={requirements}
              siteId={currentSite?.id}
              searchQuery={searchQuery} />
          )}
        </div>
      )}
    </div>
  )
}
