"use client"

import { SearchInput } from "@/app/components/ui/search-input"
import { GroupingSelector } from "@/app/components/ui/grouping-selector"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { ViewSelector, type ViewType } from "@/app/components/view-selector"
import { useLocalization } from "@/app/context/LocalizationContext"
import { RecordDateFilter } from "./RecordDateFilter"
import type { RecordDateRange } from "../lib/list-filter"

type SortBy = "newest" | "oldest" | "title_asc" | "title_desc" | "updated_at"

interface RecordsToolbarProps {
  searchQuery: string
  onSearchChange: (value: string) => void
  groupBy: string
  onGroupChange: (value: string) => void
  suggestions?: readonly { value: string; label: string }[]
  dateRange: RecordDateRange
  onDateChange: (value: RecordDateRange) => void
  sortBy: SortBy
  onSortChange: (value: SortBy) => void
  viewType: ViewType
  onViewChange: (value: ViewType) => void
}

export function RecordsToolbar(props: RecordsToolbarProps) {
  const { t } = useLocalization()
  const groups = [
    { value: "status", label: t("records.groupBy.status") || "Status" },
    { value: "category", label: t("records.groupBy.category") || "Category" },
    { value: "team_member", label: t("records.groupBy.teamMember") || "Team Member" },
    { value: "date", label: t("records.groupBy.date") || "Date (Month)" },
  ]
  const groupLabel = t("records.groupBy") || "Group by"
  const localizedSortLabel = t("content.sortBy")
  const sortLabel = localizedSortLabel === "content.sortBy" ? "Sort by" : localizedSortLabel

  const search = (mobile = false) => (
    <SearchInput placeholder={t("records.search") || "Search records..."} value={props.searchQuery}
      onChange={event => props.onSearchChange(event.target.value)}
      alwaysExpanded={mobile} containerClassName={mobile ? "w-full" : "w-64 max-w-full"}
      className="w-full bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20" />
  )
  const dates = <RecordDateFilter value={props.dateRange} onChange={props.onDateChange} />
  const sort = <SortDropdown sortBy={props.sortBy} setSortBy={props.onSortChange} title={sortLabel} options={[
    { value: "newest", label: t("records.sort.newest") || "Newest" },
    { value: "oldest", label: t("records.sort.oldest") || "Oldest" },
    { value: "updated_at", label: "Updated At" },
    { value: "title_asc", label: t("records.sort.titleAsc") || "Title (A-Z)" },
    { value: "title_desc", label: t("records.sort.titleDesc") || "Title (Z-A)" },
  ]} />
  const views = <ViewSelector currentView={props.viewType} onViewChange={props.onViewChange} showCalendar showGraph />

  return (
    <MobileFiltersDrawer controls={views}>
      <FilterContainer>
        <FilterSection mobileOnly title={t("common.search") || "Search"}>{search(true)}</FilterSection>
        <FilterSection zone="search" desktopOnly>{search()}</FilterSection>
        {(props.viewType === "table" || props.viewType === "kanban") && <FilterSection title={groupLabel}>
          <GroupingSelector label={groupLabel} value={props.groupBy} onChange={props.onGroupChange} defaults={groups} suggestions={props.suggestions} />
        </FilterSection>}
        <FilterSection title={t("common.dateRange") || "Date range"}>{dates}</FilterSection>
        <FilterSection title={sortLabel}>{sort}</FilterSection>
      </FilterContainer>
    </MobileFiltersDrawer>
  )
}