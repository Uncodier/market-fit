import type { ExtendedTask } from './hooks/useControlCenterData'
import type { DateRangeSelection } from '@/lib/dates/date-range-presets'
import { addDays, startOfDay } from 'date-fns'

export const filterFields = ['status', 'assigneeId', 'stage', 'leadId', 'categoryId', 'type'] as const
export type TaskFilterField = typeof filterFields[number]
export type DueDateRange = { startDate: Date; endDate: Date; preset: DateRangeSelection }
export type TaskFilters = Record<TaskFilterField, string[]> & { dueDate?: DueDateRange }
export type TaskFilterCounts = Record<TaskFilterField, Map<string, number>>

export function emptyTaskFilters(dueDate?: DueDateRange): TaskFilters {
  return { status: [], assigneeId: [], stage: [], leadId: [], categoryId: [], type: [], dueDate }
}

export function countTaskGroups(filters: TaskFilters) {
  return filterFields.reduce((count, field) => count + filters[field].length, 0)
}

export function countTaskFilters(filters: TaskFilters) {
  return countTaskGroups(filters) + (filters.dueDate ? 1 : 0)
}

export function hasLocalTaskFilters(filters: TaskFilters, search: string) {
  return !!search.trim() || filterFields.some(field => filters[field].length > 0)
}

// Use the next local midnight, not a fixed 24 hours or the last millisecond of the day.
export function dueDateBounds(range: DueDateRange) {
  return {
    from: startOfDay(range.startDate).toISOString(),
    until: addDays(startOfDay(range.endDate), 1).toISOString(),
  }
}

export const statusPresets = {
  all: [], new: ['pending'], completed: ['completed', 'failed', 'canceled'],
} satisfies Record<string, ExtendedTask['status'][]>

export function taskStatusTab(statuses: string[]): keyof typeof statusPresets | 'custom' {
  for (const key of ['all', 'new', 'completed'] as const) {
    const preset = statusPresets[key]
    if (preset.length === statuses.length && preset.every(status => statuses.includes(status))) return key
  }
  return 'custom'
}

export function taskFilterValues(task: ExtendedTask): Record<TaskFilterField, string> {
  return {
    status: task.status,
    assigneeId: task.assignee ?? '',
    stage: task.stage ?? task.rawStage ?? '',
    leadId: task.lead_id ?? '',
    categoryId: task.category_id ?? '',
    type: task.type?.trim() || '',
  }
}

export function filterTasks(tasks: ExtendedTask[], filters: TaskFilters, search: string) {
  // The due date range has already been applied in the paginated task query.
  const query = search.trim().toLowerCase()
  const counts: TaskFilterCounts = {
    status: new Map(), assigneeId: new Map(), stage: new Map(),
    leadId: new Map(), categoryId: new Map(), type: new Map(),
  }
  const matchedByStatus: Record<string, number> = {}
  const rows = tasks.filter(task => {
    if (query && !task.title.toLowerCase().includes(query) && !task.description?.toLowerCase().includes(query)) return false
    const values = taskFilterValues(task)
    const misses = filterFields.filter(field => filters[field].length && !filters[field].includes(values[field]))
    // Count each option under the other filters, so alternatives stay visible in a multi-select group.
    if (misses.length > 1) return false
    for (const field of misses.length ? misses : filterFields) {
      const value = values[field]
      counts[field].set(value, (counts[field].get(value) ?? 0) + 1)
    }
    if (misses.length) return false
    matchedByStatus[task.status] = (matchedByStatus[task.status] ?? 0) + 1
    return true
  })
  return { rows, counts, matchedByStatus }
}