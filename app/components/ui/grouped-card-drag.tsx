import { useRef, useState, type ReactNode } from 'react'
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd'
import { toast } from 'sonner'
import { GripHorizontal } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { getGroupMoveTarget, type CollectionGroup, type GroupMove } from '@/lib/collections/grouping'

export function GroupedCardDrag<T>({ groups, move, getKey, children }: {
  groups: readonly CollectionGroup<T>[]; move: GroupMove<T>; getKey: (row: T) => string
  children: (saving: boolean) => ReactNode
}) {
  const { t } = useLocalization()
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  // Realtime refreshes can replace a relation behind the same caption while a card is lifted.
  const lifted = useRef<{ id: string; source: string | null | undefined; targets: Map<string, string | null | undefined> } | null>(null)

  async function drop({ destination, source, draggableId, reason }: DropResult) {
    const snapshot = lifted.current
    lifted.current = null
    if (reason !== 'DROP' || pending.current || !snapshot || snapshot.id !== draggableId || !destination || destination.droppableId === source.droppableId) return
    const row = groups.find(group => group.key === source.droppableId)?.rows.find(item => getKey(item) === draggableId)
    const group = groups.find(item => item.key === destination.droppableId)
    if (!row || !group || snapshot.source === undefined || move.canMove?.(row) === false || move.getTarget(row) !== snapshot.source) return
    const target = getGroupMoveTarget(group, move)
    if (target === undefined || snapshot.targets.get(group.key) !== target || target === move.getTarget(row)) return
    pending.current = true
    setSaving(true)
    try {
      // The owner updates/revalidates its row after a successful save. No speculative change to roll back.
      await move.save(row, target)
    } catch {
      toast.error(t('collectionGrouping.moveFailed'))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }
  return <DragDropContext onBeforeDragStart={({ source, draggableId }) => {
    const row = groups.find(group => group.key === source.droppableId)?.rows.find(item => getKey(item) === draggableId)
    lifted.current = row ? { id: draggableId, source: move.getTarget(row), targets: new Map(groups.map(group => [group.key, getGroupMoveTarget(group, move)])) } : null
  }} onDragEnd={drop}>{children(saving)}</DragDropContext>
}

export function GroupDropArea({ id, disabled, children }: { id: string; disabled: boolean; children: ReactNode }) {
  return <Droppable droppableId={id} isDropDisabled={disabled}>{(provided, state) =>
    <div ref={provided.innerRef} {...provided.droppableProps} className={`min-h-16 space-y-2 p-2 ${state.isDraggingOver ? 'bg-accent ring-2 ring-inset ring-primary/40' : ''}`}>
      {children}{provided.placeholder}
    </div>}</Droppable>
}

export function GroupDragCard({ id, index, disabled, children }: { id: string; index: number; disabled: boolean; children: ReactNode }) {
  const { t } = useLocalization()
  return <Draggable draggableId={id} index={index} isDragDisabled={disabled}>{provided =>
    <div ref={provided.innerRef} {...provided.draggableProps} {...provided.dragHandleProps}>
      {!disabled && <span title={t('collectionGrouping.moveCard')} className="flex h-6 cursor-grab items-center justify-center rounded-t bg-muted text-muted-foreground active:cursor-grabbing">
        <GripHorizontal aria-hidden className="size-4" /><span className="sr-only">{t('collectionGrouping.moveCard')}</span>
      </span>}
      {children}
    </div>}</Draggable>
}