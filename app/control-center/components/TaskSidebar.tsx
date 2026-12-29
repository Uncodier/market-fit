"use client"

import { ScrollArea } from '@/app/components/ui/scroll-area'
import { SidebarFilterRow } from '@/app/components/ui/sidebar-filter-row'
import { stickyHeaderBorderClassName } from '@/app/components/ui/sticky-header-styles'
import { useLocalization } from '@/app/context/LocalizationContext'
import { countTaskFilters } from '../task-filters'
import { TaskFilterGroups, type TaskFilterGroupsProps } from './TaskFilterGroups'

interface TaskSidebarProps extends TaskFilterGroupsProps {
  isCollapsed: boolean
  hasSearch: boolean
  onReset: () => void
  total: number
  matched: number
}

export function TaskSidebar({ isCollapsed, hasSearch, onReset, total, matched, ...groups }: TaskSidebarProps) {
  const { t } = useLocalization()
  const all = !hasSearch && countTaskFilters(groups.filters) === 0
  return (
    <aside inert={isCollapsed} aria-label={t('controlCenter.filter.title')}
      className="task-sidebar flex h-[calc(100dvh-var(--topbar-height,64px))] w-full flex-col overflow-hidden border-r bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className={`flex h-[var(--workspace-header-height)] w-[318px] shrink-0 items-center px-3 ${stickyHeaderBorderClassName}`}>
        <SidebarFilterRow selected={all} aria-pressed={all} label={t('controlCenter.sidebar.allTasks')}
          icon={<span className="text-sm leading-none">📋</span>} onClick={onReset}
          trailing={
            <span aria-live="polite" className="ml-2 shrink-0 tabular-nums text-muted-foreground">
              <span className="sr-only">{t('controlCenter.sidebar.results')}: </span>{matched}/{total}
            </span>
          }
        />
      </div>
      <ScrollArea className="min-h-0 w-[318px] flex-1">
        <div className="w-[318px] px-3 pb-4"><TaskFilterGroups {...groups} /></div>
      </ScrollArea>
    </aside>
  )
}