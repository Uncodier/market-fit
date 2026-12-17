import { useRef, useState, type ReactNode } from "react"
import { Button } from "@/app/components/ui/button"
import { Plus } from "@/app/components/ui/icons"
import { recordFieldLabel } from "../../lib/field-values"
import type { MoveCategoryProperty, RecordCategoryPropertyChange, SaveRecordCategoryProperty } from "../../lib/category-property-change"
import { CategoryPropertyPopover } from "./CategoryPropertyPopover"
import { SortablePropertyRows, type PropertyRowField } from "./SortablePropertyRows"

interface Props<T extends PropertyRowField> {
  fields: T[]
  categoryName?: string
  categoryId?: string
  onChange?: SaveRecordCategoryProperty
  disabled?: boolean
  renderLabel: (field: T) => ReactNode
  renderValue: (field: T) => ReactNode
  rowClassName?: (field: T) => string
}

export function RecordCategoryProperties<T extends PropertyRowField>({ fields, categoryName, categoryId, onChange,
  disabled = false, renderLabel, renderValue, rowClassName }: Props<T>) {
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const [reorder, setReorder] = useState<{ ids: string[]; move: MoveCategoryProperty } | null>(null)
  const [moveError, setMoveError] = useState("")
  const [status, setStatus] = useState("")
  const scope = `Changes apply to all records in ${categoryName || "this category"}.`

  // Project IDs only during a pending move; keep the latest value controls and field metadata.
  let rows = fields
  if (reorder && reorder.ids.length === fields.length && fields.every((f, i) => f.id === reorder.ids[i])) {
    const { fieldId, targetId, placement } = reorder.move
    const field = fields.find(f => f.id === fieldId)
    if (field) {
      const rest = fields.filter(f => f !== field)
      const at = rest.findIndex(f => f.id === targetId)
      if (at >= 0) { rest.splice(at + Number(placement === "after"), 0, field); rows = rest }
    }
  }

  async function commit(save: SaveRecordCategoryProperty, change: RecordCategoryPropertyChange) {
    if (disabled || !onChange || lock.current) throw new Error("Category editing is unavailable right now.")
    lock.current = true
    setPending(true)
    setMoveError("")
    setStatus("Saving category properties…")
    if (change.kind === "move") setReorder({ ids: fields.map(f => f.id), move: change })
    try {
      await save(change)
      setStatus(change.kind === "move" ? "Property order saved." : change.kind === "rename" ? "Property name saved." : "Property added.")
    } catch (cause) {
      setStatus("")
      throw cause
    } finally {
      lock.current = false
      setPending(false)
      setReorder(null)
    }
  }

  return <>
    <SortablePropertyRows fields={rows} disabled={disabled || pending} rowClassName={rowClassName} renderValue={renderValue}
      onStaleOrder={() => setMoveError("The category order changed. Review the properties and drag again.")}
      onMove={onChange && (change => { void commit(onChange, change).catch((cause: unknown) => {
        setMoveError(cause instanceof Error ? cause.message : "Unable to save the property order. Reload the record and try again.")
      }) })}
      renderLabel={(field, index) => !onChange ? renderLabel(field) : <CategoryPropertyPopover
        scope={scope} categoryId={categoryId} disabled={disabled} pending={pending} save={onChange} commit={commit}
        target={{ id: field.id, label: recordFieldLabel(field), previousId: rows[index - 1]?.id, nextId: rows[index + 1]?.id }}
        trigger={<button type="button" disabled={disabled || pending} aria-label={`Edit category property: ${recordFieldLabel(field)}`}
          title="Edit category property" className="flex min-h-8 min-w-0 flex-1 items-center rounded-md text-right hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-muted/60">
          {renderLabel(field)}
        </button>} />} />
    {onChange && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
      <CategoryPropertyPopover scope={scope} disabled={disabled} pending={pending} save={onChange} commit={commit}
        trigger={<Button type="button" variant="ghost" size="sm" data-permission="update" disabled={disabled || pending}
          className="min-h-8 gap-2 rounded-md px-2 py-1 text-sm font-normal text-muted-foreground">
          <Plus aria-hidden className="size-3.5" /> Add property
        </Button>} />
      <span className="break-words text-xs text-muted-foreground">{scope}</span>
      <span role="status" className={pending ? "text-xs text-muted-foreground" : "sr-only"}>{status}</span>
      {moveError && <p role="alert" className="w-full break-words px-2 text-xs text-destructive">{moveError}</p>}
    </div>}
  </>
}