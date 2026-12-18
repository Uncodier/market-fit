import { useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { DragDropContext, Draggable, Droppable, useKeyboardSensor, useTouchSensor, type DraggableProvidedDragHandleProps, type DropResult } from "@hello-pangea/dnd"
import { toast } from "sonner"
import type { RecordCategory } from "../actions"
import { groupSidebarCategories, type SaveSidebarOrder, type SaveSidebarParent } from "../lib/sidebar-category-order"
import { useSidebarCategoryMouse } from "./use-sidebar-category-mouse"

export interface SidebarCategoryBranch {
  hasChildren: boolean
  expanded: boolean
  setExpanded: (open: boolean) => void
}

interface Props {
  categories: RecordCategory[]
  onReorder?: SaveSidebarOrder
  onReparent?: SaveSidebarParent
  children: (category: RecordCategory, dragProps: DraggableProvidedDragHandleProps | null, branch: SidebarCategoryBranch) => ReactNode
}

const root = "root"
const listId = (parent: string | null) => parent === null ? root : `children:${parent}`
const nonMouseSensors = [useKeyboardSensor, useTouchSensor]

export function SortableRecordCategories({ categories, onReorder, onReparent, children }: Props) {
  const groups = useMemo(() => groupSidebarCategories(categories), [categories])
  const byId = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const [draft, setDraft] = useState<{ parent: string | null; rows: RecordCategory[]; source: RecordCategory[] } | null>(null)
  const [savingParent, setSavingParent] = useState(false)
  const pending = useRef(false)
  const lift = useRef<{ list: string; rows: RecordCategory[] } | null>(null)
  const canDrag = !!(onReorder || onReparent) && categories.length > 1 && categories.every(c => c.sidebar_position !== undefined)

  function setExpanded(id: string, open: boolean) {
    setClosed(current => {
      if (open === !current.has(id)) return current
      const next = new Set(current)
      if (open) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function reorder(moved: RecordCategory, siblings: RecordCategory[], from: number, to: number) {
    if (pending.current || !canDrag || !onReorder || from === to || siblings[from]?.id !== moved.id || !siblings[to]) return
    const parent = moved.parent_category_id ?? null
    const current = groups.get(parent)
    if (!current || current.length > 1000 || current.length !== siblings.length ||
      current.some((c, i) => c.id !== siblings[i].id || c.site_id !== moved.site_id)) {
      toast.error("The category list changed. Drag again to reorder it.")
      return
    }
    const next = [...current]
    next.splice(from, 1)
    next.splice(to, 0, current[from])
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

  function drop(result: DropResult) {
    const start = lift.current
    lift.current = null
    const { source, destination } = result
    if (!start || result.reason !== "DROP" || !destination || source.droppableId !== destination.droppableId || start.list !== source.droppableId) return
    const moved = start.rows[source.index]
    if (moved?.id === result.draggableId) void reorder(moved, start.rows, source.index, destination.index)
  }

  const { feedback, ...pointerHandlers } = useSidebarCategoryMouse({
    enabled: canDrag && !!onReparent, busy: () => pending.current || !!lift.current, byId,
    open: id => setExpanded(id, true),
    reorder(source, target) {
      const siblings = groups.get(source.parent_category_id ?? null)
      if (siblings) void reorder(source, siblings, siblings.indexOf(source), siblings.indexOf(target))
    },
    async nest(source, parent) {
      if (!onReparent || pending.current) return
      pending.current = true
      setSavingParent(true)
      try {
        const saved = await onReparent(source, parent)
        if (saved.error) toast.error(saved.error)
      } catch {
        toast.error("Unable to move the category. Refresh and try again.")
      } finally {
        pending.current = false
        setSavingParent(false)
      }
    },
  })

  function list(parent: string | null): ReactNode {
    const source = groups.get(parent)
    if (!source?.length) return null
    const rows = draft?.parent === parent && draft.source === source ? draft.rows : source
    const draggable = canDrag && (!!onReparent || rows.length > 1) && rows.length <= 1000
    function contents(category: RecordCategory, dragProps: DraggableProvidedDragHandleProps | null = null) {
      const hasChildren = groups.has(category.id)
      const expanded = !closed.has(category.id)
      const over = feedback?.over === category.id
      // The transparent top edge spans the category header's bottom margin so moving
      // slowly into the new zone doesn't briefly leave the target and disarm it.
      const zone = over && feedback.armed && <div data-category-child-drop={category.id} className="relative -mt-[3px] pl-[14px] pt-[3px]">
        <div className="truncate rounded border border-dashed border-primary bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground">Drop inside {category.name}</div>
      </div>
      const targetStyle = over && feedback.waiting ? "[&_[data-category-row]:first-child]:bg-accent" : ""
      return <><div className={targetStyle}>
        {over && feedback.before && !feedback.armed && <div aria-hidden className="relative h-0"><div className="absolute inset-x-0 top-0 border-t-2 border-primary" /></div>}
        {children(category, dragProps, { hasChildren, expanded, setExpanded: open => setExpanded(category.id, open) })}
        {zone && (feedback.outlet ? createPortal(zone, feedback.outlet) : zone)}
      </div>
        {hasChildren && expanded && <div className="my-1 ml-[14px] border-l border-border/50 pl-4">{list(category.id)}</div>}
        {over && feedback.before === false && !feedback.armed && <div aria-hidden className="relative h-0"><div className="absolute inset-x-0 bottom-0 border-b-2 border-primary" /></div>}
      </>
    }
    if (!draggable) return rows.map(c => <div key={c.id}>{contents(c)}</div>)
    const id = listId(parent)
    // Keyboard and touch continue to move complete subtrees inside one sibling list only.
    return <Droppable droppableId={id} type={id}>{provided => <div ref={provided.innerRef} {...provided.droppableProps}>
      {rows.map((c, i) => <Draggable key={c.id} draggableId={c.id} index={i} isDragDisabled={!!draft || savingParent} disableInteractiveElementBlocking>
        {(item, snapshot) => <div ref={item.innerRef} {...item.draggableProps}
          className={feedback?.source === c.id ? "rounded-md bg-card opacity-60 shadow-md" : snapshot.isDragging ? "rounded-md bg-card shadow-md" : undefined}>
          {contents(c, item.dragHandleProps)}
        </div>}
      </Draggable>)}
      {provided.placeholder}
    </div>}</Droppable>
  }

  if (!canDrag) return <>{list(null)}</>
  // Sensor lists contain hooks, so remount the context if the available sensors change.
  return <DragDropContext key={onReparent ? "tree" : "order"} enableDefaultSensors={!onReparent} sensors={onReparent ? nonMouseSensors : undefined}
    dragHandleUsageInstructions={onReparent ? "Press Space to lift. Use the arrow keys to reorder siblings, Space to drop or Escape to cancel. To change a category's parent, edit its template and choose Parent Category." : undefined}
    onBeforeDragStart={({ source }) => {
      const parent = source.droppableId === root ? null : source.droppableId.slice("children:".length)
      const rows = groups.get(parent)
      lift.current = rows ? { list: source.droppableId, rows } : null
    }} onDragEnd={drop}><div {...pointerHandlers}>{list(null)}</div></DragDropContext>
}