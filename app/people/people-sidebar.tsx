
import { cn } from "@/lib/utils"
import { Button } from "@/app/components/ui/button"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"
import { Search } from "@/app/components/ui/icons"
import { BusinessFilterFields, BusinessSearchCost } from './business-filter-fields'
import { useBusinessCopy } from './business-copy'
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { SavedListsPanel } from "./saved-lists-panel"
import type { PeopleWorkspace } from "./use-people-workspace"
import { PersonFilterFields } from "./person-filter-fields"
import { CompanyFilterFields } from "./company-filter-fields"
import { ActivityJobFilterFields } from "./activity-job-filter-fields"
import { FundingSignalFilterFields } from "./funding-signal-filter-fields"
export function PeopleSidebar({ workspace }: { workspace: PeopleWorkspace }) {
  const copy = useBusinessCopy()
  const {
    t,
    isSidebarCollapsed,
    sidebarLeft,
    peopleTab,
    switchTab, business,
    showResultsOnMobile,
    loading,
    availableIcps,
    icpListLoading,
    icpListError,
    refreshIcps,
    savedSectionOpenDefaults,
    setSavedSectionOpenDefaults,
    setQuery,
    setIndustries,
    setPersonIndustriesExclude,
    setLocations,
    setEmployeeFrom,
    setEmployeeTo,
    setRevenueFrom,
    setRevenueTo,
    setPersonNameChips,
    setPersonNameInput,
    setPersonHeadlineChips,
    setPersonHeadlineInput,
    setJobTitleChips,
    setJobTitleInput,
    setSkills,
    setCompanies,
    setKeywords,
    setPersonLinkedinIds,
    setPersonLinkedinIdsInputText,
    setRoleDateSince,
    setRoleDateUntil,
    setRoleYearsOnPositionStart,
    setRoleYearsOnPositionEnd,
    setJobPostingTitleChips,
    setJobPostingTitleInput,
    setJobPostingDescriptionChips,
    setJobPostingDescriptionInput,
    setJobFeaturedDateFrom,
    setJobFeaturedDateTo,
    setIncludeRemote,
    setIsJobActive,
    setJobLocations,
    setJobLocationsExclude,
    setFundingRange,
    setFundingType,
    setFundingDateRange,
    setFundingRangeTouched,
    setTechnologies,
    setOrgDomains,
    setOrgDomainsInputText,
    setOrgBulkDomain,
    setOrgDescription,
    setOrgLocations,
    setOrgIndustries,
    setOrgIndustriesExclude,
    setOrgLinkedinIds,
    setOrgLinkedinIdsInputText,
    setOrgFoundedRange,
    setSimpleEventSource,
    setSimpleEventReason,
    setSimpleEventDateRange,
    setRequireDeal,
    setRequireSiteVisit,
    handleLoadIcp,
    handleDeleteIcp,
    handleOpenEditIcp,
    onClickSearch,
  } = workspace
  return (
    <div className={cn(
      "fixed top-[var(--topbar-height,64px)] bottom-[var(--workspace-dock-space,env(safe-area-inset-bottom,0px))] transition-[width,opacity,left] duration-200 ease-in-out z-10 bg-background md:bg-transparent",
      isSidebarCollapsed ? "w-0 opacity-0 pointer-events-none" : "w-full md:w-[319px] opacity-100",
      showResultsOnMobile ? "hidden md:block" : "block"
    )} inert={isSidebarCollapsed} style={{ left: sidebarLeft }}>
      <div className="h-full bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-r relative flex flex-col">
        <div className={`shrink-0 min-h-[var(--workspace-header-height)] flex items-center p-2 ${stickyHeaderBorderClassName}`}>
          <Tabs value={peopleTab} onValueChange={v => switchTab(v === 'businesses' || v === 'saved' ? v : 'search')} className="w-full">
            <TabsList className="grid w-full grid-cols-3 h-10 [&>button]:min-w-0 [&>button]:px-1 [&>button]:text-xs">
              <TabsTrigger value="search">{copy.peopleTab}</TabsTrigger>
              <TabsTrigger value="businesses">{copy.businessTab}</TabsTrigger>
              <TabsTrigger value="saved">{copy.listsTab}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain p-4', peopleTab === 'saved' ? 'flex flex-col' : 'space-y-4')}>
            {peopleTab === 'saved' && (
              <SavedListsPanel
                lists={availableIcps}
                loading={icpListLoading}
                error={icpListError}
                onRetry={refreshIcps}
                onLoad={handleLoadIcp}
                onDelete={handleDeleteIcp}
                onEdit={handleOpenEditIcp}
                t={t}
                openSections={savedSectionOpenDefaults}
                onSectionOpenChange={(status, open) => setSavedSectionOpenDefaults(previous => ({ ...previous, [status]: open }))}
              />
            )}
            {peopleTab === 'businesses' && <>
              <BusinessSearchCost business={business} />
              <BusinessFilterFields business={business} />
            </>}
            {peopleTab === "search" && (
            <>
            <PersonFilterFields workspace={workspace} />
            <CompanyFilterFields workspace={workspace} />
            <div className="space-y-3">
              <h3 className="flex items-center text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2" style={{ fontSize: '10.8px' }}>🎯 {t('people.filters.buyingIntent') || 'Buying Intent'}</h3>
              <div className="space-y-3">
              <ActivityJobFilterFields workspace={workspace} />
              <FundingSignalFilterFields workspace={workspace} />
              </div>
            </div>
            </>
            )}
          </div>
          {peopleTab !== 'saved' && (
            <div className="grid min-h-[var(--workspace-header-height,64px)] w-full shrink-0 grid-cols-2 items-center gap-2 border-t border-black/5 bg-background px-4 py-2 dark:border-white/5 md:py-4">
              {peopleTab === 'businesses' ? <>
                <Button type="button" variant="outline" className="h-10 w-full" onClick={business.clear}>{t('people.search.clear') || 'Clear'}</Button>
                <Button type="submit" form="business-search" className="h-10 w-full gap-2 !min-w-0" disabled={business.loading || !business.prepared.filters}>
                  <Search className="h-4 w-4" />{business.loading ? copy.loading : t('people.search.btnShort') || 'Search'}
                </Button>
              </> : <>
              <Button
                variant="outline"
                className="h-10 w-full"
                onClick={()=>{ setQuery(""); setIndustries([]); setPersonIndustriesExclude([]); setLocations([]); setEmployeeFrom(""); setEmployeeTo(""); setRevenueFrom(""); setRevenueTo(""); setPersonNameChips([]); setPersonNameInput(""); setPersonHeadlineChips([]); setPersonHeadlineInput(""); setJobTitleChips([]); setJobTitleInput(""); setSkills([]); setCompanies([]); setKeywords([]); setTechnologies([]); setJobPostingTitleChips([]); setJobPostingTitleInput(""); setJobPostingDescriptionChips([]); setJobPostingDescriptionInput(""); setJobFeaturedDateFrom(undefined); setJobFeaturedDateTo(undefined); setIncludeRemote(false); setIsJobActive(false); setJobLocations([]); setJobLocationsExclude([]); setFundingDateRange({}); setFundingType(""); setFundingRange([0, 0]); setFundingRangeTouched(false); setPersonLinkedinIds([]); setPersonLinkedinIdsInputText(""); setOrgDomains([]); setOrgDomainsInputText(""); setOrgBulkDomain(""); setOrgDescription(""); setOrgLocations([]); setOrgIndustries([]); setOrgIndustriesExclude([]); setOrgLinkedinIds([]); setOrgLinkedinIdsInputText(""); setOrgFoundedRange({}); setSimpleEventSource(null); setSimpleEventReason(null); setSimpleEventDateRange({}); setRequireDeal(false); setRequireSiteVisit(false); setRoleDateSince(undefined); setRoleDateUntil(undefined); setRoleYearsOnPositionStart(""); setRoleYearsOnPositionEnd(""); }}
              >
                {t('people.search.clear') || 'Clear'}
              </Button>
              <Button className="h-10 w-full gap-2 !min-w-0" onClick={onClickSearch} disabled={loading}>
                <Search className="h-4 w-4" />
                {loading ? (t('people.search.searching') || 'Searching…') : (t('people.search.btnShort') || 'Search')}
              </Button>
              </>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
