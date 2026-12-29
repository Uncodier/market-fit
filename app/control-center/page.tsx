"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useEffect, useMemo } from "react"
import { TaskSidebar } from "./components/TaskSidebar"
import { TaskKanban } from "./components/TaskKanban"
import { TasksTable } from "./components/TasksTable"
import { cn } from "@/lib/utils"
import { TaskPageHeader } from "./components/TaskPageHeader"
import { ViewSelector } from "@/app/components/view-selector"
import { TaskCalendar } from "@/app/control-center/components/TaskCalendar"
import { TaskFilterModal } from "./components/TaskFilterModal"
import { TaskStatusFilter } from "./components/TaskStatusFilter"
import { SearchInput } from "@/app/components/ui/search-input"
import { ToolbarFilterButton } from "@/app/components/ui/toolbar-filter-button"
import { ToolbarIconButton } from "@/app/components/ui/toolbar-icon-button"
import { Button } from "@/app/components/ui/button"
import { ToolbarSelectionCount } from "@/app/components/ui/toolbar-selection-count"
import { ControlCenterSkeleton } from "./components/ControlCenterSkeleton"
import { EmptyState } from "@/app/components/ui/empty-state"
import { ChevronDown, ClipboardList, Loader, XCircle } from "@/app/components/ui/icons"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { GroupingSelector } from "@/app/components/ui/grouping-selector"
import { CollectionGroupingBoard } from "@/app/components/ui/collection-grouping-board"
import { useCollectionGrouping } from "@/app/hooks/use-collection-grouping"
import { groupCollection } from "@/lib/collections/grouping"
import { useKanbanEditAccess } from "@/app/hooks/use-kanban-edit-access"
import { moveTaskGroup } from "./move-task-group"
import { taskGroupingFields, taskStatusLabel } from "./task-grouping"
import { TaskBoardCard } from "./components/TaskBoardCard"

import { useControlCenterPage } from "./hooks/useControlCenterPage"
import { countTaskGroups, emptyTaskFilters, hasLocalTaskFilters } from "./task-filters"

export default function ControlCenterPage() {
  const {
    siteId, refreshTask, t, listEmpty, categories, leads, users, tasks, totalCounts, counts, matchedByStatus, isLoading, hasSite,
    tasksError, refreshTasks, isMobile, isSidebarCollapsed, setIsSidebarCollapsed, searchQuery, setSearchQuery, viewType,
    setViewType, currentPage, itemsPerPage, isFilterModalOpen, setIsFilterModalOpen, filters, setFilters, resetFilters,
    statusFilter, setStatusFilter, sortBy, setSortBy, selectedTasks, setSelectedTasks, isBulkActionLoading, kanbanPagination,
    sidebarLeft, handleUpdateTaskStatus, handleTaskClick, toggleTaskSelection, handleBulkDelete, handleBulkStatusChange,
    handleLoadMoreKanban, filteredTasks, handlePageChange, handleItemsPerPageChange,
  } = useControlCenterPage()
  const localFilters = hasLocalTaskFilters(filters, searchQuery)
  const activeGroups = countTaskGroups(filters)
  const filtered = localFilters || !!filters.dueDate
  const total = Object.values(totalCounts).reduce((sum, count) => sum + count, 0)
  const groupProps = { tasks, categories, filters, onChange: setFilters }
  const canEdit = useKanbanEditAccess(siteId)
  const fields = useMemo(() => taskGroupingFields(t, categories, canEdit && siteId ? {
    siteId, async save(id, field, source, target) {
      await moveTaskGroup(siteId, id, field, source, target)
      await refreshTask(id)
    },
  } : undefined), [t, categories, canEdit, siteId, refreshTask])
  const grouping = useCollectionGrouping(filteredTasks, fields, 'status')
  const { field } = grouping
  const boardGroups = viewType === 'kanban' && field ? groupCollection(filteredTasks, field, t('collectionGrouping.missing')) : null
  useEffect(() => {
    const title = t("operations.controlCenter.title")
    document.title = `${title} | Market Fit`
    window.dispatchEvent(new CustomEvent("breadcrumb:update", {
      detail: { title, path: "/control-center", section: "Control Center" },
    }))
  }, [t])

  const previewContent = usePreviewHandoff('controlCenter', isLoading && !tasksError && !filtered && currentPage === 1 && sortBy === 'priority')
  if (previewContent) return previewContent

  if (isLoading) {
    return <ControlCenterSkeleton 
      sidebarLeft={sidebarLeft}
      isSidebarCollapsed={isSidebarCollapsed}
    />
  }

  return (
    <div className="workspace-collection relative flex">
      <TopBarListState empty={listEmpty} />
      {/* Sidebar - hidden on mobile */}
      <div 
        className={cn(
          "hidden md:block fixed top-[var(--topbar-height,64px)] bottom-0 transition-[width,opacity,left] duration-300 ease-in-out z-[100]",
          isSidebarCollapsed ? "w-0 opacity-0" : "w-[319px] opacity-100"
        )}
        style={{ left: sidebarLeft }}
      >
        {!isMobile && <TaskSidebar key={siteId} {...groupProps}
          counts={counts}
          matched={filteredTasks.length}
          total={total}
          hasSearch={!!searchQuery.trim()}
          onReset={resetFilters}
          isCollapsed={isSidebarCollapsed}
        />}
      </div>

      {/* Main content */}
      <div 
        className={cn(
          "relative flex min-w-0 flex-1 flex-col transition-all duration-300 ease-in-out",
          !isSidebarCollapsed ? "md:ml-0" : ""
        )}
        style={{
          marginLeft: `-${sidebarLeft}`,
          width: `calc(100% + ${sidebarLeft})`
        }}
      >
        {/* Header */}
          <TaskPageHeader
            dueDate={filters.dueDate}
            onDueDateChange={dueDate => setFilters({ ...filters, dueDate })}
            isMobile={isMobile}
            isSidebarCollapsed={isSidebarCollapsed}
            toggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            sidebarLeft={sidebarLeft}
            leftContent={
              selectedTasks.size > 0 ? (
                <div className="flex flex-wrap md:flex-nowrap items-center gap-4 lg:gap-8 md:overflow-hidden">
                  <ToolbarSelectionCount>
                    {t("operations.controlCenter.selected", { count: selectedTasks.size })}
                  </ToolbarSelectionCount>
                  <span className="text-sm text-muted-foreground hidden sm:inline">
                    {t("operations.controlCenter.chooseBulkAction")}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedTasks(new Set())}
                      disabled={isBulkActionLoading}
                    >
                      {t("common.cancel")}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          className="inline-flex items-center justify-center whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 bg-secondary text-secondary-foreground hover:bg-secondary/80 h-9 gap-2 rounded-full px-4"
                          disabled={isBulkActionLoading}
                        >
                          {isBulkActionLoading ? (
                            <Loader className="h-4 w-4 animate-spin" />
                          ) : null}
                          {t("operations.controlCenter.bulkActions")}
                          <ChevronDown className="h-3 w-3 opacity-50" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-40">
                        <DropdownMenuItem
                          className="cursor-pointer"
                          onClick={() => handleBulkStatusChange('completed')}
                        >
                          {t("complete")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="cursor-pointer"
                          onClick={() => handleBulkStatusChange('canceled')}
                        >
                          {t("common.cancel")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="cursor-pointer text-destructive focus:text-destructive"
                          onClick={handleBulkDelete}
                        >
                          {t("common.delete")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              ) : (
              <div className="flex min-w-0 flex-col md:flex-row items-stretch md:items-center gap-4 lg:gap-8 md:overflow-hidden">
                <TaskStatusFilter
                  selectedFilter={statusFilter}
                  onFilterChange={setStatusFilter}
                  className="px-0 py-0 border-0 min-h-0"
                />
              </div>
              )
            }
            mobileSearch={selectedTasks.size === 0 && <SearchInput placeholder={t('controlCenter.search')}
              value={searchQuery} onChange={event => setSearchQuery(event.target.value)} alwaysExpanded containerClassName="w-full" />}
            rightContent={
              <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
                {!isMobile && selectedTasks.size === 0 && (
                  <SearchInput
                    placeholder={t('controlCenter.search')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"
                  />
                )}
                <ToolbarFilterButton label={t("controlCenter.filter.title")} count={activeGroups} onClick={() => setIsFilterModalOpen(true)} />
                {viewType !== 'calendar' && grouping.suggestions.length > 0 && (
                  <GroupingSelector {...grouping} defaults={[{ value: 'status', label: t('controlCenter.filter.status') }]}
                    onChange={value => { grouping.onChange(value); handlePageChange(1) }} />
                )}
                {activeGroups > 0 && (
                  <ToolbarIconButton label={t('controlCenter.filters.clear')} onClick={() => setFilters(emptyTaskFilters(filters.dueDate))}>
                    <XCircle className="h-4 w-4" aria-hidden />
                  </ToolbarIconButton>
                )}
                
                <SortDropdown sortBy={sortBy} setSortBy={setSortBy} title={t("controlCenter.sortBy")}
                  options={[
                    { value: "priority", label: t("priority") },
                    { value: "newest", label: t("controlCenter.sort.newest") },
                    { value: "oldest", label: t("controlCenter.sort.oldest") },
                    { value: "dueDateNearest", label: t("operations.controlCenter.dueDateNearest") },
                    { value: "dueDateOldest", label: t("operations.controlCenter.dueDateOldest") },
                  ]}
                />

              </div>
            }
            viewContent={
              <ViewSelector
                  currentView={viewType}
                  onViewChange={(view) => { if (view !== "graph") setViewType(view) }}
                  showCalendar={true}
                />
            }
          />

        {/* Content */}
        <div className={cn("flex min-h-0 flex-1 flex-col overflow-auto bg-muted/30 transition-colors duration-300 ease-in-out", !isMobile && "pt-[var(--workspace-header-height)]")}>
          <div 
            className="flex flex-1 flex-col transition-all duration-300 ease-in-out"
            style={{ 
              paddingLeft: isMobile ? '0px' : `calc(${sidebarLeft} + ${!isSidebarCollapsed ? "319px" : "0px"})`
            }}
          >
            {!hasSite ? (
              <p role="status" className="p-6 text-sm text-muted-foreground">{t("controlCenter.empty.selectSite")}</p>
            ) : tasksError ? (
              <div role="alert" className="flex flex-wrap items-center gap-3 p-6 text-sm">
                <p>{t("controlCenter.error.load")}</p>
                <Button variant="outline" size="sm" onClick={() => void refreshTasks().catch(() => undefined)}>{t("common.retry")}</Button>
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-4 md:p-8">
                <EmptyState 
                  icon={<ClipboardList className="h-8 w-8 text-muted-foreground" />}
                  title={t(filtered ? 'controlCenter.empty.filteredTitle' : 'controlCenter.empty.title')}
                  description={t(filtered ? 'operations.controlCenter.emptySearchDescription' : 'controlCenter.empty.desc')}
                  variant="fancy"
                />
              </div>
            ) : (
              <div className={cn("min-h-full min-w-0", viewType === "kanban" ? "py-4 md:py-8" : "p-4 md:p-8")}>
                {boardGroups ? (
                  <CollectionGroupingBoard key={`${siteId}:${grouping.value}`} groups={boardGroups} move={field?.move} getKey={task => task.id}
                    renderCard={(task, ordered) => <TaskBoardCard task={task} statusLabel={taskStatusLabel(task.status, t)}
                      isSelected={selectedTasks.has(task.id)} onToggle={() => toggleTaskSelection(task.id)}
                      onOpen={() => handleTaskClick(task, ordered)} />} />
                ) : viewType === "kanban" ? (
                <TaskKanban
                  tasks={filteredTasks}
                  readOnly={!canEdit}
                  sortBy={sortBy}
                  onUpdateTaskStatus={handleUpdateTaskStatus}
                  onTaskClick={handleTaskClick}
                  kanbanPagination={kanbanPagination}
                  onLoadMore={handleLoadMoreKanban}
                  totalCounts={localFilters ? matchedByStatus : totalCounts}
                  selectedTasks={selectedTasks}
                  onToggleTaskSelection={toggleTaskSelection}
                />
              ) : viewType === "calendar" ? (
                <TaskCalendar
                  key={filters.dueDate?.startDate.getTime()}
                  initialDate={filters.dueDate?.startDate}
                  tasks={filteredTasks}
                  onTaskClick={handleTaskClick}
                />
              ) : (
                <TasksTable
                  tasks={filteredTasks}
                  field={field}
                  currentPage={currentPage}
                  itemsPerPage={itemsPerPage}
                  onPageChange={handlePageChange}
                  onItemsPerPageChange={handleItemsPerPageChange}
                  onTaskClick={handleTaskClick}
                  selectedTasks={selectedTasks}
                  onToggleTaskSelection={toggleTaskSelection}
                />
              )}
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Filter Modal */}
      {isFilterModalOpen && <TaskFilterModal key={siteId} {...groupProps}
        onClose={() => setIsFilterModalOpen(false)}
        leads={leads}
        users={users}
      />}
    </div>
  )
} 