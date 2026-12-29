"use client"

import { isTaskStatus, TASK_STATUSES } from "../task-data"
import { useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { useLayout } from "@/app/context/LayoutContext"
import { useIsMobile } from "@/app/hooks/use-mobile-view"
import { useAutoCollapseSidebar } from "@/app/hooks/use-auto-collapse-sidebar"
import { createClient } from "@/utils/supabase/client"
import { Task } from "@/app/types"

import { countTaskFilters, dueDateBounds, emptyTaskFilters, filterTasks, statusPresets, taskStatusTab, type TaskFilters } from "../task-filters"

import { toast } from "react-hot-toast"

import { useCommandK } from "@/app/hooks/use-command-k"
import { navigateToTask } from "@/lib/navigation/navigation-helpers"

import { useLocalization } from "@/app/context/LocalizationContext"
import { useControlCenterData, ExtendedTask, enrichTasks, TASK_LIST_SELECT, type KanbanPaginationState } from "../hooks/useControlCenterData"

type TaskListView = "table" | "kanban" | "calendar"
type Pagination = Record<string, KanbanPaginationState>
const DEFAULT_PAGINATION: Pagination = Object.fromEntries(TASK_STATUSES
  .map(status => [status, { page: 1, hasMore: true, isLoading: false }]))

export function useControlCenterPage() {
  const { t } = useLocalization()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { currentSite, isLoading: isSiteLoading } = useSite()
  const { sidebarWidth } = useLayout()
  const isMobile = useIsMobile()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useAutoCollapseSidebar()
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)
  const [filters, updateFilters] = useState(emptyTaskFilters)
  const [filterSite, setFilterSite] = useState(currentSite?.id)
  const {
    categories,
    leads,
    users,
    tasks,
    listEmpty,
    totalCounts,
    initialKanbanPagination,
    isLoading,
    tasksError,
    refreshTasks,
    refreshTask,
    updateTasksCache,
  } = useControlCenterData(currentSite?.id, isFilterModalOpen, filterSite === currentSite?.id ? filters.dueDate : undefined)
  const [searchQuery, updateSearch] = useState("")
  const view = searchParams.get("view")
  const viewType: TaskListView = view === "table" || view === "calendar" ? view : "kanban"
  const setViewType = (next: TaskListView) => {
    const url = new URL(window.location.href)
    if (next === "kanban") url.searchParams.delete("view")
    else url.searchParams.set("view", next)
    window.history.replaceState(null, "", url)
  }
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(10)
  const statusFilter = taskStatusTab(filters.status)
  const [sortBy, setSortBy] = useState<"priority" | "newest" | "oldest" | "dueDateNearest" | "dueDateOldest">("priority")
  const [selectedTasks, setSelectedTasks] = useState<Set<string>>(new Set())
  const [isBulkActionLoading, setIsBulkActionLoading] = useState(false)

  const resetResults = () => {
    setCurrentPage(1)
    if (selectedTasks.size) setSelectedTasks(new Set())
  }
  const setFilters = (next: TaskFilters) => {
    updateFilters(next)
    resetResults()
  }
  const setStatusFilter = (tab: keyof typeof statusPresets) => setFilters({ ...filters, status: statusPresets[tab] })
  const setSearchQuery = (query: string) => {
    updateSearch(query)
    resetResults()
  }
  const resetFilters = () => {
    updateSearch('')
    setFilters(emptyTaskFilters())
  }
  if (filterSite !== currentSite?.id) {
    setFilterSite(currentSite?.id)
    resetFilters()
  }

  // Kanban pagination state
  const base = initialKanbanPagination ?? DEFAULT_PAGINATION
  const [loadingPages, setLoadingPages] = useState<{ base: Pagination; statuses: string[] }>({ base, statuses: [] })
  const kanbanPagination = { ...base }
  if (loadingPages.base === base) {
    for (const status of loadingPages.statuses) kanbanPagination[status] = { ...base[status], isLoading: true }
  }

  // Initialize command+k hook
  useCommandK()

  // Calculate sidebar left position based on layout state
  const sidebarLeft = `${isMobile ? 0 : sidebarWidth}px`

  // Update breadcrumb when component mounts
  useEffect(() => {
    // Update the page title for the browser tab
    document.title = "Control Center | Market Fit"
    
    // Emit a custom event to update the breadcrumb
    const event = new CustomEvent('breadcrumb:update', {
      detail: {
        title: "Control Center",
        path: "/control-center",
        section: 'Control Center'
      }
    })
    
    window.dispatchEvent(event)
    
    // Cleanup when component unmounts
    return () => {
      document.title = "Market Fit"
    }
  }, [])

  // Listen for task creation events
  useEffect(() => {
    const handleTaskCreated = () => {
      refreshTasks()
    }

    window.addEventListener('task:created', handleTaskCreated)

    return () => {
      window.removeEventListener('task:created', handleTaskCreated)
    }
  }, [refreshTasks])

  // Handle task status update
  const handleUpdateTaskStatus = async (taskId: string, newStatus: string, newPosition?: number) => {
    if (!currentSite || !isTaskStatus(newStatus)) throw new Error('Invalid task move')

    const supabase = createClient()
    
    if (newPosition !== undefined) {
      // The RPC accepts a 1-based destination position, not a priority value.
      const { error } = await supabase.rpc('reorder_task_priorities', {
        p_task_id: taskId,
        p_new_position: newPosition,
        p_status: newStatus,
        p_site_id: currentSite.id
      })

      if (error) throw new Error('Failed to reorder task')
    } else {
      // Simple status update without priority change
      const { data, error } = await supabase
        .from('tasks')
        .update({ status: newStatus })
        .eq('id', taskId)
        .eq('site_id', currentSite.id)
        .select('id').single()

      if (error || !data) throw new Error('Failed to update task status')
    }

    await refreshTasks()
  }

  // Handle task click
  const handleTaskClick = (task: ExtendedTask, order: ExtendedTask[] = []) => {
    navigateToTask({
      taskId: task.id,
      taskTitle: task.title,
      origin: { siteId: currentSite?.id, rows: order },
      router
    })
  }

  const toggleTaskSelection = (taskId: string) => {
    setSelectedTasks((prev) => {
      const next = new Set(prev)
      if (next.has(taskId)) {
        next.delete(taskId)
      } else {
        next.add(taskId)
      }
      return next
    })
  }

  const refreshTasksAfterBulkAction = async () => {
    await refreshTasks()
  }

  const handleBulkDelete = async () => {
    if (!currentSite || selectedTasks.size === 0) return
    if (!confirm(`Are you sure you want to delete ${selectedTasks.size} tasks?`)) return

    const count = selectedTasks.size
    const ids = Array.from(selectedTasks)
    setIsBulkActionLoading(true)

    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('tasks')
        .delete()
        .in('id', ids)
        .eq('site_id', currentSite.id)

      if (error) throw error

      setSelectedTasks(new Set())
      await refreshTasksAfterBulkAction()
      toast.success(`${count} tasks deleted successfully`)
    } catch (error) {
      console.error('Error in bulk delete:', error)
      toast.error('Failed to delete some tasks')
    } finally {
      setIsBulkActionLoading(false)
    }
  }

  const handleBulkStatusChange = async (newStatus: string) => {
    if (!currentSite || selectedTasks.size === 0 || !isTaskStatus(newStatus)) return

    const count = selectedTasks.size
    const ids = Array.from(selectedTasks)
    setIsBulkActionLoading(true)

    try {
      const supabase = createClient()
      const updatePayload: { status: Task["status"]; completed_date?: string } = { status: newStatus }
      if (newStatus === 'completed') {
        updatePayload.completed_date = new Date().toISOString()
      }

      const { error } = await supabase
        .from('tasks')
        .update(updatePayload)
        .in('id', ids)
        .eq('site_id', currentSite.id)

      if (error) throw error

      setSelectedTasks(new Set())
      await refreshTasksAfterBulkAction()
      toast.success(`Status updated for ${count} tasks`)
    } catch (error) {
      console.error('Error in bulk status change:', error)
      toast.error('Failed to update status for some tasks')
    } finally {
      setIsBulkActionLoading(false)
    }
  }

  // Handle load more for kanban columns
  const handleLoadMoreKanban = async (status: string) => {
    if (!isTaskStatus(status)) return
    const currentPagination = kanbanPagination[status]
    if (!currentPagination || currentPagination.isLoading || !currentPagination.hasMore) return

    if (!currentSite) return

    setLoadingPages(prev => ({ base, statuses: [...(prev.base === base ? prev.statuses : []), status] }))

    try {
      const supabase = createClient()
      const itemsPerPage = 50
      const offset = currentPagination.page * itemsPerPage

      // Fetch more tasks for this specific status
      const query = supabase
        .from('tasks')
        .select(TASK_LIST_SELECT)
        .eq('site_id', currentSite.id)
        .eq('status', status)
      if (filters.dueDate) {
        const { from, until } = dueDateBounds(filters.dueDate)
        query.gte('scheduled_date', from).lt('scheduled_date', until)
      }
      const { data: moreTasks, error } = await query
        .order('priority', { ascending: false })
        .order('scheduled_date', { ascending: true })
        .range(offset, offset + itemsPerPage - 1)

      if (error) throw error

      // Enrich the new tasks with user data
      const enrichedMoreTasks = await enrichTasks(moreTasks)

      updateTasksCache((prev) => {
        if (!prev) return prev
        const existingTaskIds = new Set(prev.tasks.map((t) => t.id))
        const newTasks = enrichedMoreTasks.filter((t) => !existingTaskIds.has(t.id))
        // Persist page offsets with their date-scoped rows when switching between cached ranges.
        const kanbanPagination = { ...prev.kanbanPagination, [status]: {
          page: currentPagination.page + 1, isLoading: false,
          hasMore: offset + moreTasks.length < prev.totalCounts[status] && moreTasks.length === itemsPerPage,
        } }
        return { ...prev, tasks: [...prev.tasks, ...newTasks], kanbanPagination }
      })
    } catch (error) {
      console.error('Error loading more tasks:', error)
      toast.error("Failed to load more tasks")
    } finally {
      setLoadingPages(prev => prev.base !== base ? prev : { base, statuses: prev.statuses.filter(item => item !== status) })
    }
  }

  const { rows, counts, matchedByStatus } = filterTasks(tasks, filters, searchQuery)
  const filteredTasks = rows.sort((a, b) => {
    if (sortBy === 'priority') {
      const priorityDiff = (b.priority || 0) - (a.priority || 0)
      if (priorityDiff !== 0) return priorityDiff

      const dateA = new Date(a.scheduled_date || 0).getTime()
      const dateB = new Date(b.scheduled_date || 0).getTime()
      return dateA - dateB
    }

    if (sortBy === 'dueDateNearest') {
      const dueDateA = new Date(a.scheduled_date || 0).getTime()
      const dueDateB = new Date(b.scheduled_date || 0).getTime()
      return dueDateA - dueDateB
    }

    if (sortBy === 'dueDateOldest') {
      const dueDateA = new Date(a.scheduled_date || 0).getTime()
      const dueDateB = new Date(b.scheduled_date || 0).getTime()
      return dueDateB - dueDateA
    }

    const dateA = new Date(a.created_at || 0).getTime()
    const dateB = new Date(b.created_at || 0).getTime()

    if (sortBy === 'newest') return dateB - dateA
    if (sortBy === 'oldest') return dateA - dateB
    return 0
  })

  // Handle page change
  const handlePageChange = (page: number) => {
    setCurrentPage(page)
  }

  // Handle items per page change
  const handleItemsPerPageChange = (value: string) => {
    setItemsPerPage(parseInt(value))
    setCurrentPage(1)
  }

  const getTotalActiveFilters = () => countTaskFilters(filters)
  return {
    siteId: currentSite?.id, refreshTask, t, listEmpty, categories, leads, users, tasks, totalCounts, counts, matchedByStatus,
    isLoading: isSiteLoading || isLoading, hasSite: !!currentSite?.id, tasksError, refreshTasks, isMobile,
    isSidebarCollapsed, setIsSidebarCollapsed, searchQuery, setSearchQuery, viewType, setViewType, currentPage, itemsPerPage,
    isFilterModalOpen, setIsFilterModalOpen, filters, setFilters, resetFilters, statusFilter, setStatusFilter, sortBy, setSortBy,
    selectedTasks, setSelectedTasks, isBulkActionLoading, kanbanPagination, sidebarLeft, handleUpdateTaskStatus, handleTaskClick,
    toggleTaskSelection, handleBulkDelete, handleBulkStatusChange, handleLoadMoreKanban, filteredTasks, handlePageChange,
    handleItemsPerPageChange, getTotalActiveFilters,
  }
}
