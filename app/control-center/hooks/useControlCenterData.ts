import { useCallback, useMemo } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { createClient } from '@/utils/supabase/client'
import { siteMembersService } from '@/app/services/site-members-service'
import { Category, Task } from '@/app/types'
import { getUserData } from '@/app/services/user-service'
import { normalizeControlTask, TASK_STATUSES, type TaskQueryRow } from '../task-data'
import { dueDateBounds, type DueDateRange } from '../task-filters'

export interface ExtendedTask extends Task {
  // The normalized stage omits legacy unknown values. Do not mistake them for SQL NULL when moving.
  rawStage?: string | null
  leadName?: string
  assigneeName?: string
  assigneeAvatarUrl?: string
  comments_count?: number
}

export interface KanbanPaginationState {
  page: number
  hasMore: boolean
  isLoading: boolean
}

export interface TasksBundle {
  tasks: ExtendedTask[]
  totalCounts: Record<string, number>
  taskTypes: string[]
  kanbanPagination: Record<string, KanbanPaginationState>
}

const EMPTY_TASKS: ExtendedTask[] = []
export const TASK_LIST_SELECT = '*, leads:leads!tasks_lead_id_fkey(id, name), comments_count:task_comments(count)'

function loadedTaskTypes(tasks: ExtendedTask[]) {
  return Array.from(new Set(tasks.map(task => task.type).filter((type): type is string => !!type?.trim()))).sort()
}

export async function enrichTasks(rawTasks: TaskQueryRow[]): Promise<ExtendedTask[]> {
  // Keep lookups local to this load; do not reuse names across sites or sessions.
  const assigneeIds = Array.from(new Set(rawTasks.map((task) => task.assignee).filter(
    (id): id is string => Boolean(id)
  )))
  const assignees = new Map<string, Awaited<ReturnType<typeof getUserData>>>()
  let nextAssignee = 0

  await Promise.all(Array.from({ length: Math.min(4, assigneeIds.length) }, async () => {
    while (nextAssignee < assigneeIds.length) {
      const id = assigneeIds[nextAssignee++]
      assignees.set(id, await getUserData(id))
    }
  }))

  return rawTasks.map((task) => ({
    ...normalizeControlTask(task),
    rawStage: task.stage,
    leadName: task.leads?.name,
    assigneeName: task.assignee ? assignees.get(task.assignee)?.name : undefined,
    assigneeAvatarUrl: task.assignee ? assignees.get(task.assignee)?.avatar_url?.trim() || undefined : undefined,
    comments_count: task.comments_count?.[0]?.count || 0,
  }))
}

async function fetchTasksBundle(siteId: string, bounds?: ReturnType<typeof dueDateBounds>): Promise<TasksBundle> {
  const supabase = createClient()
  const allTasks: TaskQueryRow[] = []
  const counts: Record<string, number> = {}

  for (const status of TASK_STATUSES) {
    const query = supabase
      .from('tasks')
      .select(TASK_LIST_SELECT, { count: 'exact' })
      .eq('site_id', siteId)
      .eq('status', status)
    if (bounds) query.gte('scheduled_date', bounds.from).lt('scheduled_date', bounds.until)
    const { data: statusTasks, count, error } = await query
      .order('priority', { ascending: false })
      .order('scheduled_date', { ascending: true })
      .limit(50)

    if (error) throw error
    counts[status] = count || 0
    if (statusTasks) allTasks.push(...statusTasks)
  }

  const enrichedTasks = await enrichTasks(allTasks)
  const kanbanPagination = TASK_STATUSES.reduce((acc, status) => {
    acc[status] = {
      page: 1,
      hasMore: (counts[status] || 0) > 50,
      isLoading: false,
    }
    return acc
  }, {} as Record<string, KanbanPaginationState>)

  return {
    tasks: enrichedTasks,
    totalCounts: counts,
    taskTypes: loadedTaskTypes(enrichedTasks),
    kanbanPagination,
  }
}

async function fetchCategories(siteId: string): Promise<Category[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('site_id', siteId)
    .eq('is_active', true)

  if (error) throw error
  return data || []
}

async function fetchLeads(siteId: string): Promise<Array<{ id: string; name: string }>> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from('leads')
    .select('id, name')
    .eq('site_id', siteId)
    .order('name')

  if (error) throw error
  return data || []
}

async function fetchUsers(siteId: string): Promise<Array<{ id: string; name: string }>> {
  return siteMembersService.getAssigneeOptions(siteId)
}

export function useControlCenterData(siteId?: string, filterModalOpen = false, dueDate?: DueDateRange) {
  const { mutate } = useSWRConfig()
  const bounds = useMemo(() => dueDate && dueDateBounds(dueDate), [dueDate])
  const tasksKey = useMemo(() => {
    if (!siteId) return null
    return bounds ? ['control-center-tasks', siteId, bounds] as const : ['control-center-tasks', siteId] as const
  }, [siteId, bounds])
  const categoriesKey = siteId ? ['control-center-categories', siteId] : null
  const leadsKey = filterModalOpen && siteId ? ['control-center-leads', siteId] : null
  const usersKey = filterModalOpen && siteId ? ['control-center-users', siteId] : null

  const {
    data: tasksBundle,
    error: tasksError,
    isLoading: isTasksLoading,
    mutate: mutateTasks,
  } = useSWR(tasksKey, ([, id, range]: NonNullable<typeof tasksKey>) => fetchTasksBundle(id, range), { keepPreviousData: false })

  const { data: categoriesData, mutate: mutateCategories } = useSWR(
    categoriesKey,
    ([, id]) => fetchCategories(id),
    { keepPreviousData: false }
  )

  const { data: leadsData } = useSWR(leadsKey, ([, id]) => fetchLeads(id), { keepPreviousData: false })

  const { data: usersData } = useSWR(usersKey, ([, id]) => fetchUsers(id), { keepPreviousData: false })

  const categories = categoriesData || []
  const leads = leadsData || []
  const users = usersData || []
  const tasks = tasksBundle?.tasks || EMPTY_TASKS
  const totalCounts = tasksBundle?.totalCounts || {
    pending: 0,
    in_progress: 0,
    completed: 0,
    failed: 0,
    canceled: 0,
  }
  const taskTypes = tasksBundle?.taskTypes || []
  const initialKanbanPagination = tasksBundle?.kanbanPagination

  const isLoading = isTasksLoading && !tasksBundle

  const refreshTasks = useCallback(async () => {
    await mutateTasks()
  }, [mutateTasks])

  // A scalar edit need not reload five status columns or discard previously loaded pages.
  const refreshTask = useCallback(async (id: string) => {
    if (!siteId || !tasksKey) throw new Error('No active workspace')
    const { data, error } = await createClient().from('tasks').select(TASK_LIST_SELECT).eq('site_id', siteId).eq('id', id).single()
    if (error || !data) throw new Error('Task could not be refreshed')
    const [saved] = await enrichTasks([data])
    // Merge into the latest cache after the read so concurrent page loads and other task edits survive.
    await mutate<TasksBundle>(tasksKey, current => {
      if (!current || !current.tasks.some(task => task.id === id)) return current
      const rows = current.tasks.map(task => task.id === id ? saved : task)
      return { ...current, tasks: rows, taskTypes: loadedTaskTypes(rows) }
    }, { revalidate: false, throwOnError: true })
  }, [mutate, siteId, tasksKey])

  const refreshCategories = useCallback(async () => {
    await mutateCategories()
  }, [mutateCategories])

  const updateTasksCache = useCallback(
    (updater: TasksBundle | ((prev: TasksBundle | undefined) => TasksBundle | undefined)) => {
      // A late page must only update the range that requested it.
      if (tasksKey) void mutate<TasksBundle>(tasksKey, updater, false)
    },
    [mutate, tasksKey]
  )

  const fetchAllTasksForSite = useCallback(async (id: string): Promise<ExtendedTask[]> => {
    const supabase = createClient()
    const { data: tasksData, error } = await supabase
      .from('tasks')
      .select(`
        *,
        leads:leads!tasks_lead_id_fkey (
          id,
          name
        ),
        comments_count:task_comments(count)
      `)
      .eq('site_id', id)
      .order('priority', { ascending: false })
      .order('scheduled_date', { ascending: true })

    if (error) throw error
    return enrichTasks(tasksData || [])
  }, [])

  const refreshCounts = useCallback(async (id: string) => {
    const supabase = createClient()
    const counts: Record<string, number> = {}

    for (const status of TASK_STATUSES) {
      const { count, error } = await supabase
        .from('tasks')
        .select('*', { count: 'exact', head: true })
        .eq('site_id', id)
        .eq('status', status)

      if (error) throw error
      counts[status] = count || 0
    }

    return counts
  }, [])

  return {
    categories,
    leads,
    users,
    tasks,
    taskTypes,
    totalCounts,
    initialKanbanPagination,
    listEmpty: siteId && !bounds && tasksBundle && !isTasksLoading && !tasksError
      ? !tasks.length && Object.values(totalCounts).every(count => count === 0) : undefined,
    isLoading,
    tasksError,
    refreshTasks,
    refreshTask,
    refreshCategories,
    updateTasksCache,
    fetchAllTasksForSite,
    refreshCounts,
    mutateTasks,
  }
}
