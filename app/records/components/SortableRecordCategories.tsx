import { useMemo, useRef, useState, type ReactNode } from "react"
import { DragDropContext, Draggable, Droppable, type DraggableProvidedDragHandleProps, type DropResult } from "@hello-pangea/dnd"
import { toast } from "sonner"
import type { RecordCategory } from "../actions"
import type { SaveSidebarOrder } from "../lib/sidebar-category-order"
import { groupSidebarCategories } from "../lib/sidebar-category-order"

interface Props {
  categories: RecordCategory[]
  onReorder?: SaveSidebarOrder
  children: (category: RecordCategory, dragProps?: DraggableProvidedDragHandleProps | null) => ReactNode
}

const root = "root"
const listId = (parent: string | null) => parent === null ? root : `children:${parent}`

export function SortableRecordCategories({ categories, onReorder, children }: Props) {
  const groups = useMemo(() => groupSidebarCategories(categories), [categories])
  const [draft, setDraft] = useState<{ parent: string | null; rows: RecordCategory[]; source: RecordCategory[] } | null>(null)
  const pending = useRef(false)
  const lift = useRef<{ list: string; rows: RecordCategory[] } | null>(null)
  const canDrag = !!onReorder && categories.length > 1 && categories.every(c => c.sidebar_position !== undefined)

  async function drop(result: DropResult) {
    const start = lift.current
    lift.current = null
    const { source, destination } = result
    if (pending.current || !canDrag || !onReorder || !start || result.reason !== "DROP" || !destination ||
      source.droppableId !== destination.droppableId || start.list !== source.droppableId || source.index === destination.index) return
    const moved = start.rows[source.index]
    if (!moved || moved.id !== result.draggableId || !start.rows[destination.index]) return
    const parent = moved.parent_category_id ?? null
    const current = groups.get(parent)
    if (!current || current.length !== start.rows.length || current.some((c, i) => c.id !== start.rows[i].id)) {
      toast.error("The category list changed. Drag again to reorder it.")
      return
    }
    const next = [...current]
    next.splice(source.index, 1)
    next.splice(destination.index, 0, current[source.index])
    pending.current = true
    setDraft({ parent, rows: next, source: current })
    try {
      const saved = await onReorder(moved.site_id, parent, current.map(c => c.id), next.map(c => c.id))
      if (saved.error) toast.error(saved.error)
    } catch {
      toast.error("Unable to save the category order. Refresh and try again.")
    } finally {
      pending.current = false
      setDraft(null)
    }
  }

  function list(parent: string | null) {
    const source = groups.get(parent)
    if (!source?.length) return null
    const rows = draft?.parent === parent && draft.source === source ? draft.rows : source
    const draggable = canDrag && rows.length > 1 && rows.length <= 1000
    function contents(category: RecordCategory, dragProps?: DraggableProvidedDragHandleProps | null) {
      return <>{children(category, dragProps)}{groups.has(category.id) &&
        <div className="my-1 ml-[14px] border-l border-border/50 pl-4">{list(category.id)}</div>}</>
    }
    if (!draggable) return rows.map(c => <div key={c.id}>{contents(c)}</div>)
    const id = listId(parent)
    // A separate type per sibling list prevents reparenting, even during keyboard drags.
    return <Droppable droppableId={id} type={id}>{provided => <div ref={provided.innerRef} {...provided.droppableProps}>
      {rows.map((c, i) => <Draggable key={c.id} draggableId={c.id} index={i} isDragDisabled={!!draft} disableInteractiveElementBlocking>
        {(item, snapshot) => <div ref={item.innerRef} {...item.draggableProps} className={snapshot.isDragging ? "rounded-md bg-card shadow-md" : undefined}>
          {contents(c, item.dragHandleProps)}
        </div>}
      </Draggable>)}
      {provided.placeholder}
    </div>}</Droppable>
  }

  if (!canDrag) return <>{list(null)}</>
  return <DragDropContext onBeforeDragStart={({ source }) => {
    const parent = source.droppableId === root ? null : source.droppableId.slice("children:".length)
    const rows = groups.get(parent)
    lift.current = rows ? { list: source.droppableId, rows } : null
  }} onDragEnd={drop}>{list(null)}</DragDropContext>
}