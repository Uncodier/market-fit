import { useId, useRef, type ReactNode } from "react"
import {
  closestCenter, DndContext, KeyboardSensor, pointerWithin, PointerSensor, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent,
} from "@dnd-kit/core"
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripHorizontal } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { recordFieldLabel } from "../../lib/field-values"
import type { MoveCategoryProperty } from "../../lib/category-property-change"

export interface PropertyRowField { id: string; name: string; label?: string }

// A pointer dropped over the document title, body, or outside the pane is not a reorder.
const collisionDetection: CollisionDetection = args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)

interface RowProps {
  field: PropertyRowField
  label: ReactNode
  value: ReactNode
  className?: string
  canSort: boolean
  disabled: boolean
}

function PropertyRow({ field, label, value, className, canSort, disabled }: RowProps) {
  const blocked = disabled || !canSort
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
    useSortable({ id: field.id, disabled: blocked, attributes: { roleDescription: "sortable property" } })
  const name = recordFieldLabel(field)
  return <div ref={setNodeRef} role="group" aria-label={name}
    className={cn("group/property relative min-w-0", className, isDragging && "z-10 rounded-md bg-background shadow-md")}
    style={{ transform: CSS.Translate.toString(transform), transition }}>
    <div className="flex min-w-0 items-center justify-end">
      {canSort && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={`Reorder ${name}`} title="Drag to reorder for all records in this category"
        className="flex size-8 shrink-0 touch-none select-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(hover:hover)]:opacity-0 group-hover/property:opacity-100 group-focus-within/property:opacity-100 aria-pressed:opacity-100 aria-disabled:cursor-default cursor-grab active:cursor-grabbing">
        <GripHorizontal aria-hidden className="size-4 rotate-90" />
      </button>}
      {label}
    </div>
    <div className="min-w-0">{value}</div>
  </div>
}

type Move = (change: MoveCategoryProperty) => void
interface Props<T extends PropertyRowField> {
  fields: T[]
  disabled: boolean
  onMove?: Move
  onStaleOrder: () => void
  renderLabel: (field: T, index: number) => ReactNode
  renderValue: (field: T) => ReactNode
  rowClassName?: (field: T) => string
}

export function SortablePropertyRows<T extends PropertyRowField>({ fields, disabled, onMove, onStaleOrder, renderLabel, renderValue, rowClassName }: Props<T>) {
  const contextId = useId()
  const lift = useRef<{ ids: string[]; move: Move } | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = fields.map(f => f.id)
  const canSort = !!onMove && ids.length > 1
  const labelFor = (id: string | number) => {
    const field = fields.find(f => f.id === id)
    return field ? recordFieldLabel(field) : "Property"
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${labelFor(active.id)}, position ${ids.indexOf(String(active.id)) + 1} of ${ids.length}.`,
    onDragOver: ({ over }) => over ? `Position ${ids.indexOf(String(over.id)) + 1} of ${ids.length}.` : undefined,
    onDragEnd: ({ active }) => `Dropped ${labelFor(active.id)}.`,
    onDragCancel: () => "Reorder cancelled.",
  }

  function drop({ active, over }: DragEndEvent) {
    const start = lift.current
    lift.current = null
    if (disabled || !onMove || !start || !over || active.id === over.id) return
    if (ids.length !== start.ids.length || ids.some((id, index) => id !== start.ids[index])) {
      onStaleOrder()
      return
    }
    const from = ids.indexOf(String(active.id)), to = ids.indexOf(String(over.id))
    if (from >= 0 && to >= 0) start.move({ kind: "move", fieldId: ids[from], targetId: ids[to], placement: from < to ? "after" : "before" })
  }

  if (!canSort) return <>{fields.map((field, index) =>
    <div key={field.id} role="group" aria-label={recordFieldLabel(field)} className={cn("min-w-0", rowClassName?.(field))}>
      <div className="flex min-w-0 items-center">{renderLabel(field, index)}</div>
      <div className="min-w-0">{renderValue(field)}</div>
    </div>)}</>

  return <DndContext id={contextId} sensors={sensors} collisionDetection={collisionDetection}
    accessibility={{ announcements, screenReaderInstructions: { draggable: "Reorder properties for every record in this category. Press Space to pick up a property, Up or Down to move, Space to drop, or Escape to cancel." } }}
    onDragStart={() => { lift.current = disabled ? null : { ids, move: onMove } }}
    onDragCancel={() => { lift.current = null }} onDragEnd={drop}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {fields.map((field, index) => <PropertyRow key={field.id} field={field} className={rowClassName?.(field)}
        label={renderLabel(field, index)} value={renderValue(field)} canSort={canSort} disabled={disabled} />)}
    </SortableContext>
  </DndContext>
}