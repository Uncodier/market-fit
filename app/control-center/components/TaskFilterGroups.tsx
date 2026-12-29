"use client"

import { useId, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { isEmojiIcon } from '@/app/components/ui/category-icon'
import { Input } from '@/app/components/ui/input'
import { Check, ChevronDown } from '@/app/components/ui/icons'
import { sidebarFilterRowStyle } from '@/app/components/ui/sidebar-filter-row'
import { useLocalization } from '@/app/context/LocalizationContext'
import { JOURNEY_STAGES, TASK_TYPES } from '@/app/leads/types'
import { cn } from '@/lib/utils'
import type { ExtendedTask } from '../hooks/useControlCenterData'
import { TASK_STATUSES } from '../task-data'
import { taskStatusLabel } from '../task-grouping'
import { TaskPersonAvatar } from './TaskPersonAvatar'
import { filterFields, taskFilterValues, type TaskFilterCounts, type TaskFilterField, type TaskFilters } from '../task-filters'

type Option = { id: string; name: string; icon?: string | null; avatar?: string; memberName?: string }
type Translate = (key: string) => string
export interface TaskFilterGroupsProps {
  tasks: ExtendedTask[]
  categories: Option[]
  filters: TaskFilters
  onChange: (filters: TaskFilters) => void
  counts?: TaskFilterCounts
  users?: Option[]
  leads?: Option[]
}

const groupEmoji = { status: '🚦', assigneeId: '👥', stage: '🪜', leadId: '👤', categoryId: '📁', type: '🏷️' }
const statusEmoji: Record<ExtendedTask['status'], string> = {
  pending: '⏳', in_progress: '🔵', completed: '✅', failed: '❌', canceled: '🚫',
}
const stageEmoji: Record<NonNullable<ExtendedTask['stage']>, string> = {
  awareness: '📣', consideration: '🔎', decision: '🎯', purchase: '🛒', retention: '💞', referral: '🤝',
}
const taskTypes = new Map(TASK_TYPES.map(type => [type.id, type]))
const optionLimit = 20

function optionEmoji(field: TaskFilterField, { id, icon }: Option) {
  if (!id) return field === 'assigneeId' ? '👤' : '➖'
  if (field === 'type') return taskTypes.get(id)?.emoji ?? groupEmoji.type
  if (field === 'status') return statusEmoji[id as ExtendedTask['status']]
  if (field === 'stage' && Object.hasOwn(stageEmoji, id)) return stageEmoji[id as keyof typeof stageEmoji]
  if (field === 'categoryId' && isEmojiIcon(icon)) return icon
  return groupEmoji[field]
}

function filterOptions({ tasks, filters, categories, users = [], leads = [] }: TaskFilterGroupsProps, t: Translate) {
  const categoryIcons = new Map(categories.map(category => [category.id, category.icon]))
  const memberPhotos = new Map<string, string>()
  const options = {
    status: new Map<string, string>(TASK_STATUSES.map(status => [status, taskStatusLabel(status, t)])),
    stage: new Map(JOURNEY_STAGES.map(stage => [stage.id, t(`controlCenter.stages.${stage.id}`)])),
    assigneeId: new Map(users.map(user => [user.id, user.name])),
    leadId: new Map(leads.map(lead => [lead.id, lead.name])),
    categoryId: new Map(categories.map(category => [category.id, category.name])),
    type: new Map<string, string>(),
  }
  // The sidebar uses the names already loaded on the tasks. Only the dialog requests the full directories.
  for (const task of tasks) {
    const values = taskFilterValues(task)
    const member = task.assigneeName?.trim() || task.assignee_details?.name?.trim()
    const lead = task.leadName?.trim() || task.leads?.name?.trim()
    if (member && values.assigneeId) options.assigneeId.set(values.assigneeId, member)
    if (task.assigneeAvatarUrl && values.assigneeId) memberPhotos.set(values.assigneeId, task.assigneeAvatarUrl)
    if (lead && values.leadId) options.leadId.set(values.leadId, lead)
    for (const field of filterFields) {
      const id = values[field]
      if (!options[field].has(id)) options[field].set(id, '')
    }
  }
  // Keep selected values removable even after a refresh removes their last matching row.
  for (const field of filterFields) {
    for (const id of filters[field]) if (!options[field].has(id)) options[field].set(id, '')
  }
  return (field: TaskFilterField) => {
    const rows = Array.from(options[field], ([id, label]) => {
      if (!id) return { id, name: t(field === 'assigneeId' ? 'controlCenter.table.unassigned' : 'collectionGrouping.missing') }
      if (field === 'type') return { id, name: taskTypes.get(id)?.name || id.replace(/_/g, ' ') }
      if (field === 'categoryId') return { id, name: label || t('unavailable'), icon: categoryIcons.get(id) }
      if (field === 'stage' && !label) return { id, name: id.replace(/_/g, ' ') }
      if (field === 'assigneeId') return { id, name: label?.trim() || t('unavailable'), memberName: label, avatar: memberPhotos.get(id) }
      return { id, name: label?.trim() || t('unavailable') }
    })
    if (field !== 'status' && field !== 'stage') {
      rows.sort((a, b) => !a.id ? -1 : !b.id ? 1 : a.name.localeCompare(b.name))
    }
    return rows
  }
}

function FilterGroup({ field, title, options, selected, counts, onSelect }: {
  field: TaskFilterField
  title: string
  options: Option[]
  selected: string[]
  counts?: Map<string, number>
  onSelect: (ids: string[]) => void
}) {
  const { t } = useLocalization()
  const id = useId()
  const [open, setOpen] = useState(field === 'status' || field === 'assigneeId')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(optionLimit)
  const expandableList = field === 'type'
  const query = search.trim().toLocaleLowerCase()
  const matches = query ? options.filter(option => option.name.toLocaleLowerCase().includes(query)) : options
  const visible = expandableList ? matches : matches.slice(0, limit)
  const summary = !open && selected.length === 1 ? options.find(option => option.id === selected[0])?.name : null
  return (
    <section className="min-w-0 py-1.5">
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" className="h-8 min-w-0 flex-1 justify-start gap-2 px-2 text-xs"
          aria-expanded={open} aria-controls={id} aria-label={title} onClick={() => { setOpen(!open); setSearch('') }}>
          <span aria-hidden className="w-4 shrink-0 text-sm leading-none">{groupEmoji[field]}</span>
          <span className="truncate">{title}</span>
          {selected.length > 0 && <span className="max-w-[45%] truncate rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
            {summary || selected.length}
          </span>}
          <ChevronDown className={cn('ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
        </Button>
        {selected.length > 0 && <Button type="button" variant="ghost" className="h-7 px-2 text-[11px] text-muted-foreground"
          aria-label={`${t('controlCenter.filters.clear')} ${title}`} onClick={() => { setSearch(''); onSelect([]) }}>
          {t('controlCenter.filters.clear')}
        </Button>}
      </div>
      <div id={id} role="group" aria-label={title} hidden={!open} className="space-y-0.5 pl-4 pt-1">
        {open && <>
          {!expandableList && (options.length > 7 || search) && <Input className="mb-1 h-7 px-2 text-xs" value={search}
            aria-label={`${t('controlCenter.search')} ${title}`} placeholder={t('controlCenter.search')}
            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
            onChange={event => { setSearch(event.target.value); setLimit(optionLimit) }} />}
          <div className={cn('space-y-0.5', !expandableList && 'max-h-48 overflow-y-auto')}>
            {matches.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t('noMatches')}</p>}
            {visible.map(option => {
              const { id, name } = option
              const active = selected.includes(id)
              return <Button key={id} type="button" variant={active ? 'secondary' : 'ghost'} data-permission="allow"
                title={name} aria-label={name} aria-pressed={active} style={sidebarFilterRowStyle}
                className="w-full min-w-0 justify-start gap-2 px-2"
                onClick={() => onSelect(active ? selected.filter(value => value !== id) : [...selected, id])}>
                {field === 'assigneeId' && id
                  ? <TaskPersonAvatar className="h-5 w-5 text-[10px]" name={option.memberName} src={option.avatar} />
                  : <span aria-hidden className="w-5 shrink-0 text-center text-sm leading-none">{optionEmoji(field, option)}</span>}
                <span className="min-w-0 flex-1 truncate text-left">{name}</span>
                {active && <Check className="size-3 shrink-0" />}
                {counts && <span className="tabular-nums text-muted-foreground">{counts.get(id) ?? 0}</span>}
              </Button>
            })}
            {matches.length > visible.length && <Button type="button" variant="ghost" size="sm" className="w-full text-xs"
              onClick={() => setLimit(limit + optionLimit)}>{t('common.loadMore')}</Button>}
          </div>
        </>}
      </div>
    </section>
  )
}

export function TaskFilterGroups(props: TaskFilterGroupsProps) {
  const { t } = useLocalization()
  const { filters, counts, onChange } = props
  const optionsFor = filterOptions(props, t)
  const titles = {
    status: t('controlCenter.filter.status'), assigneeId: t('records.groupBy.teamMember'), stage: t('controlCenter.filter.stage'),
    leadId: t('controlCenter.filter.lead'), categoryId: t('common.category'), type: t('controlCenter.sidebar.taskTypes'),
  }
  return <div className="divide-y divide-border/60">
    {filterFields.map(field => {
      const options = optionsFor(field)
      if (field === 'categoryId' && !options.some(option => option.id) && !filters[field].length) return null
      return <FilterGroup key={field} field={field} title={titles[field]} options={options}
        selected={filters[field]} counts={counts?.[field]} onSelect={ids => onChange({ ...filters, [field]: ids })} />
    })}
  </div>
}