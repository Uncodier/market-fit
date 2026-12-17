import { groupCollection, pageCollectionGroups, type GroupingField, type GroupMove } from '@/lib/collections/grouping'
import type { ExtendedTask } from './hooks/useControlCenterData'
import { isTaskStatus } from './task-data'
import { taskMoveValue, canClearTaskField, type TaskMoveField } from './task-move-fields'

type Translate = (key: string) => string
const STATUS_ORDER = ['pending', 'in_progress', 'completed', 'failed', 'canceled'] as const

export function taskStatusLabel(status: ExtendedTask['status'], t: Translate) {
  return t(`controlCenter.status.${status === 'in_progress' ? 'inProgress' : status}`)
}

type TaskEditor = { siteId: string; save: (id: string, field: TaskMoveField, source: string | null, target: string | null) => Promise<void> }

function relationValue(id: string | undefined, label: string | undefined, details?: { id: string }) {
  if (!id) return !label && !details ? null : undefined
  return label && (!details || details.id === id) ? id : undefined
}

export function taskGroupingFields(t: Translate, categories: readonly { id: string; name: string }[], editor?: TaskEditor): GroupingField<ExtendedTask>[] {
  const names = new Map(categories.map(category => [category.id, category.name]))
  const move = (field: TaskMoveField, read: (task: ExtendedTask) => string | null | undefined): GroupMove<ExtendedTask> | undefined => {
    if (!editor) return undefined
    const getTarget = (task: ExtendedTask) => task.site_id === editor.siteId ? taskMoveValue(field, read(task)) : undefined
    return { getTarget, allowClear: canClearTaskField(field), async save(task, target) {
      const source = getTarget(task)
      if (source === undefined || taskMoveValue(field, target) === undefined || (target === null && !canClearTaskField(field))) throw new Error('Invalid task move')
      if (source !== target) await editor.save(task.id, field, source, target)
    } }
  }
  const assigneeName = (task: ExtendedTask) => task.assigneeName || task.assignee_details?.name
  const leadName = (task: ExtendedTask) => task.leadName || task.leads?.name
  return [
    { value: 'stage', label: t('controlCenter.table.stage'), getValue: task => task.stage && t(`controlCenter.stages.${task.stage}`),
      move: move('stage', task => task.stage ?? task.rawStage) },
    { value: 'assignee', label: t('controlCenter.table.assignee'), getValue: assigneeName,
      move: move('assignee', task => relationValue(task.assignee, assigneeName(task), task.assignee_details)) },
    { value: 'type', label: t('controlCenter.filters.type'), getValue: task => task.type?.replace(/_/g, ' '), move: move('type', task => task.type ?? null) },
    // Task details has no scalar category edit. Category memberships can also live in task_categories.
    { value: 'category', label: t('common.category'), getValue: task => task.category_id && names.get(task.category_id) },
    { value: 'lead', label: t('controlCenter.table.lead'), getValue: leadName,
      move: move('lead_id', task => relationValue(task.lead_id, leadName(task), task.leads)) },
  ]
}

export function taskTableGroups(tasks: ExtendedTask[], field: GroupingField<ExtendedTask> | undefined,
  page: number, size: number, t: Translate) {
  const start = (page - 1) * size
  if (!field) {
    // The native table groups only the current sorted page by workflow status.
    const pageRows = tasks.slice(start, start + size)
    return STATUS_ORDER.flatMap(key => {
      const rows = pageRows.filter(row => (isTaskStatus(row.status) ? row.status : 'pending') === key)
      return rows.length ? [{ key, label: taskStatusLabel(key, t), rows, count: rows.length }] : []
    })
  }
  // In an alternate view, page through the grouped collection in display order.
  return pageCollectionGroups(groupCollection(tasks, field, t('collectionGrouping.missing')), start, size)
}