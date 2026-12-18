import { useMemo, useRef, useState } from 'react'
import type { DragStart, DropResult } from '@hello-pangea/dnd'
import { toast } from 'sonner'
import { getGroupMoveTarget } from '@/lib/collections/grouping'
import { isRealSiteId } from '@/lib/demo-utils'
import type { RecordCategory, RecordItem } from '../actions'
import { memberGroupField } from '../lib/record-members'
import type { SaveRecordProperty } from '../lib/record-properties'
import { RECORD_STATUS_OPTIONS } from '../lib/record-status'
import { recordUuid } from '../lib/record-uuid'
import type { RecordGrouping } from '../lib/table-record-order'

type Target = string | null | undefined
interface MoveProps {
  siteId?: string
  groupBy: RecordGrouping
  columns: { id: string; name: string }[]
  groups: Record<string, RecordItem[]>
  categories: RecordCategory[]
  memberLabels: Record<string, string>
  save?: SaveRecordProperty
  saveNative: (id: string, target: string) => Promise<void>
  t: (key: string) => string
}

export function useRecordKanbanMoves({ siteId, groupBy, columns, groups, categories, memberLabels, save, saveNative, t }: MoveProps) {
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const groupingId = typeof groupBy === 'string' ? groupBy : groupBy.value
  const enabled = Boolean(save && isRealSiteId(siteId))
  const targets = useMemo(() => {
    const map = new Map<string, Target>()
    if (!enabled) return map
    for (const { id, name } of columns) {
      if (typeof groupBy !== 'string' && groupBy.move) {
        map.set(id, getGroupMoveTarget({ key: id, label: name, rows: groups[id] }, groupBy.move))
      } else if (groupBy === 'status' && RECORD_STATUS_OPTIONS.includes(id)) map.set(id, id)
      else if (groupBy === 'category' && categories.some(c => c.site_id === siteId && c.id === id)) map.set(id, id)
      else if (groupBy === 'team_member') {
        if (id === 'unassigned') map.set(id, null)
        else if (recordUuid.test(id) && memberLabels[id]) map.set(id, id)
      }
    }
    return map
  }, [enabled, columns, groupBy, groups, categories, siteId, memberLabels])

  function canDrag(row: RecordItem, source: string) {
    if (!enabled || row.site_id !== siteId || !row.updated_at || row.record_can_edit === false) return false
    const member = groupBy === 'team_member' ? memberGroupField(row) : undefined
    if (groupBy === 'team_member' && (!member || member.hidden || member.relationCardinality === 'many'
      || row.category?.id !== row.category_id || row.category.site_id !== siteId)) return false
    if (typeof groupBy !== 'string' && (!groupBy.move || groupBy.move.canMove?.(row) === false)) return false
    return columns.some(({ id }) => id !== source && targets.get(id) !== undefined && !(member?.required && targets.get(id) === null))
  }

  // A refresh during a drag must not apply a different raw option behind the same caption,
  // or silently replace the document version the user picked up.
  const lift = useRef<{ row: RecordItem; groupingId: string; targets: Map<string, Target> } | null>(null)
  function onBeforeDragStart({ draggableId, source }: DragStart) {
    const row = groups[source.droppableId]?.find(r => r.id === draggableId)
    lift.current = !pending.current && row && canDrag(row, source.droppableId) ? { row, groupingId, targets } : null
  }

  async function onDragEnd({ reason, source, destination, draggableId }: DropResult) {
    const opened = lift.current
    lift.current = null
    if (!opened || opened.groupingId !== groupingId || reason !== 'DROP' || pending.current || !save || !destination
      || destination.droppableId === source.droppableId) return
    const row = groups[source.droppableId]?.find(r => r.id === draggableId)
    const target = targets.get(destination.droppableId)
    if (!row || row !== opened.row || !canDrag(row, source.droppableId) || target === undefined
      || target !== opened.targets.get(destination.droppableId)) return

    pending.current = true
    setSaving(true)
    try {
      if (typeof groupBy !== 'string' && groupBy.move) {
        if (groupBy.move.getTarget(row) === target) return
        await groupBy.move.save(row, target)
      } else if (groupBy === 'team_member') {
        const field = memberGroupField(row)
        if (!field || (field.required && target === null)) return
        const relations = { ...row.relations }
        if (target === null) delete relations[field.name]
        else relations[field.name] = target
        const result = await save(row, { relations })
        if (result.error || result.conflict) throw new Error(result.error)
      } else if ((groupBy === 'category' || groupBy === 'status') && target !== null) {
        await saveNative(row.id, target)
      } else return
      const column = columns.find(c => c.id === destination.droppableId)!
      toast.success(`${t('records.toast.movedTo')} ${column.name}`)
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('records.toast.updateFailed'))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return { canDrag, canDrop: (id: string) => !saving && targets.get(id) !== undefined, saving, onBeforeDragStart, onDragEnd }
}