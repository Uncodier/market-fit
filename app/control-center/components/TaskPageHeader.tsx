"use client"

import type { ReactNode } from "react"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { ToolbarDateRangePicker } from "@/app/components/ui/toolbar-date-range-picker"
import type { DueDateRange } from "../task-filters"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { useLocalization } from "@/app/context/LocalizationContext"
import { ControlCenterHeader } from "./ControlCenterHeader"

interface TaskPageHeaderProps {
  isMobile: boolean
  isSidebarCollapsed: boolean
  toggleSidebar: () => void
  sidebarLeft: string
  leftContent: ReactNode
  rightContent: ReactNode
  viewContent: ReactNode
  mobileSearch?: ReactNode
  dueDate?: DueDateRange
  onDueDateChange?: (range?: DueDateRange) => void
}

export function TaskPageHeader({
  isMobile, isSidebarCollapsed, toggleSidebar, sidebarLeft,
  leftContent, rightContent, viewContent, mobileSearch, dueDate, onDueDateChange,
}: TaskPageHeaderProps) {
  const { t } = useLocalization()
  const dates = onDueDateChange && (
    <ToolbarDateRangePicker
      initialStartDate={dueDate?.startDate}
      initialEndDate={dueDate?.endDate}
      rangePreset={dueDate?.preset}
      onRangeChange={(startDate, endDate, preset) => onDueDateChange({ startDate, endDate, preset })}
      clearLabel={`${t('controlCenter.filters.clear')} ${t('controlCenter.table.dueDate')}`}
      onClear={dueDate ? () => onDueDateChange() : undefined}
    />
  )

  if (isMobile) {
    return (
      <StickyHeader>
        <div className="flex min-w-0 w-full items-center justify-between gap-2">
          <MobileFiltersDrawer layout="compact" controls={viewContent}>
            <FilterContainer>
              {mobileSearch && <FilterSection mobileOnly>{mobileSearch}</FilterSection>}
              <FilterSection title={t("common.search") || "Search"}>
                {leftContent}
              </FilterSection>
              {dates && <FilterSection title={t('controlCenter.table.dueDate')}>{dates}</FilterSection>}
              <FilterSection title={t("controlCenter.sortBy") || "Sort by"}>
                {rightContent}
              </FilterSection>
            </FilterContainer>
          </MobileFiltersDrawer>
        </div>
      </StickyHeader>
    )
  }

  return (
    <ControlCenterHeader
      isSidebarCollapsed={isSidebarCollapsed}
      toggleSidebar={toggleSidebar}
      sidebarLeft={sidebarLeft}
      leftContent={leftContent}
      rightContent={<div className="flex items-center gap-2">{rightContent}{dates}{viewContent}</div>}
    />
  )
}