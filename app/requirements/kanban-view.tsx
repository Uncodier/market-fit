import { useMemo, useState } from 'react'
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd'
import { Badge } from '@/app/components/ui/badge'
import { useToast } from '@/app/components/ui/use-toast'
import { ClipboardList, ChevronDown, ChevronRight } from '@/app/components/ui/icons'
import { EmptyState } from '@/app/components/ui/empty-state'
import { GroupableBoard } from '@/app/components/ui/collection-grouping-board'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { GroupingField } from '@/lib/collections/grouping'
import { cn } from '@/lib/utils'
import { REQUIREMENT_STATUSES, KanbanColumnStyles, type Requirement, type KanbanViewProps } from './kanban-presentation'
import { RequirementBoardCard, requirementCardClass } from './requirement-board-card'
export type { RequirementFilters } from './kanban-presentation'

export function KanbanView({ requirements, emptyTitle, emptyDescription, onUpdateRequirementStatus, onRequirementClick, onGroupMove, readOnly }: KanbanViewProps) {
  const { t } = useLocalization()
  const { toast } = useToast()
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [optimistic, setOptimistic] = useState<{ source: Requirement[]; rows: Requirement[] } | null>(null)
  const rows = optimistic?.source === requirements ? optimistic.rows : requirements
  const columns = useMemo(() => REQUIREMENT_STATUSES.map(status => ({ ...status, rows: rows.filter(row => row.status === status.id) })), [rows])
  const nativeOrder = columns.flatMap(column => collapsed[column.id] ? [] : column.rows)
  const fields = useMemo<GroupingField<Requirement>[]>(() => {
    const edit = (field: 'priority' | 'type') => !readOnly && onGroupMove ? {
      getTarget: (row: Requirement) => row[field], canMove: (row: Requirement) => row.completionStatus === 'pending',
      save: async (row: Requirement, target: string | null) => {
        if (target === null) throw new Error('Required field')
        await onGroupMove(row.id, field, target)
      },
    } : undefined
    return [
    { value: 'priority', label: t('requirements.list.priority'), getValue: row => t(`requirements.priority.${row.priority}`), move: edit('priority') },
    { value: 'type', label: t('requirements.list.type'), getValue: row => t(`requirements.type.${row.type}`), move: edit('type') },
    { value: 'campaign', label: t('requirements.list.campaign'), getValue: row => row.campaignNames?.[0] },
    ]
  }, [t, readOnly, onGroupMove])

  async function move({ destination, source, draggableId }: DropResult) {
    if (readOnly || !destination || destination.droppableId === source.droppableId) return
    const target = columns.find(column => column.id === destination.droppableId)
    const item = columns.find(column => column.id === source.droppableId)?.rows.find(row => row.id === draggableId)
    if (!item || !target || item.completionStatus !== 'pending') return
    const next = columns.flatMap(column => {
      const others = column.rows.filter(row => row.id !== draggableId)
      if (column === target) others.splice(destination.index, 0, { ...item, status: target.id })
      return others
    })
    const change = { source: requirements, rows: next }
    setOptimistic(change)
    try {
      await onUpdateRequirementStatus(item.id, target.id)
      toast({ title: t('requirements.kanban.statusUpdated'), description: `${t('requirements.kanban.movedTo')} ${target.name}` })
    } catch {
      setOptimistic(current => current === change ? null : current)
      toast({ title: t('requirements.error.title'), variant: 'destructive', description: t('requirements.kanban.errorUpdating') })
    }
  }

  if (!rows.length) return <EmptyState className="flex-1" icon={<ClipboardList className="size-12 text-primary" />}
    title={emptyTitle} description={emptyDescription} variant="fancy" />

  return <GroupableBoard rows={rows} fields={fields} defaultLabel={t('common.status')} getKey={row => row.id}
    renderCard={(row, order) => <button type="button" className={requirementCardClass} onClick={() => onRequirementClick(row, order)}>
      <RequirementBoardCard row={row} />
    </button>}>
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <style>{KanbanColumnStyles}</style>
      <DragDropContext onDragEnd={move}>
        <div className="flex w-max min-w-full items-start gap-4 px-4 pb-4 md:px-8">
          {columns.map(column => <section key={column.id} aria-label={column.name}
            className={cn('flex min-w-0 max-w-full flex-col transition-all', collapsed[column.id] ? 'w-12' : 'w-[280px]')}>
            <button type="button" aria-expanded={!collapsed[column.id]} aria-label={column.name}
              className={cn('mb-2 flex items-center gap-2 rounded-md p-2 hover:bg-muted/70', collapsed[column.id] && 'flex-col')}
              onClick={() => setCollapsed(prev => ({ ...prev, [column.id]: !prev[column.id] }))}>
              {collapsed[column.id] ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
              <span className={cn('text-sm font-medium', collapsed[column.id] && 'kanban-writing-mode-vertical')}>{column.name}</span>
              <Badge variant="outline">{column.rows.length}</Badge>
            </button>
            {!collapsed[column.id] && <Droppable droppableId={column.id}>{(provided, snapshot) =>
              <div ref={provided.innerRef} {...provided.droppableProps}
                className={cn('min-h-12 w-full flex-1 rounded-md bg-muted/30 p-1', snapshot.isDraggingOver && 'bg-muted')}>
                {column.rows.map((row, index) => <Draggable key={row.id} draggableId={row.id} index={index} isDragDisabled={readOnly || row.completionStatus !== 'pending'}>{(drag, state) =>
                  <div ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps}
                    onClick={() => onRequirementClick(row, nativeOrder)} className={cn(requirementCardClass, state.isDragging && 'shadow-lg')}>
                    <RequirementBoardCard row={row} />
                  </div>}</Draggable>)}
                {provided.placeholder}
              </div>}</Droppable>}
          </section>)}
        </div>
      </DragDropContext>
    </div>
  </GroupableBoard>
}