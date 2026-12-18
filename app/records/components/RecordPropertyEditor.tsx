import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/app/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover"
import { ArrowUpRight, ChevronDown, Pencil } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import type { RecordItem } from "../actions"
import { recordFieldDate, recordFieldLabel, selectFieldValues, serializeRecordFieldDate } from "../lib/field-values"
import { descriptionProperty, readRecordProperty, recordPropertyUpdate, type RecordProperty, type SaveRecordProperty } from "../lib/record-properties"
import { RecordPropertyInput } from "./RecordPropertyInput"
import { formatRecordCurrency } from "../lib/record-field-presentation"
import { relationValueIds } from "../lib/relation-values"
import { shortCellText } from "../lib/table-media-preview"
import { RecordTableCellValue } from "./RecordTableCellValue"
import { RecordSelectChips } from "./RecordSelectChip"
import { RecordTableCheckbox } from "./RecordTableCheckbox"

interface EditorProps {
  record: RecordItem
  onSave: SaveRecordProperty
  properties: RecordProperty[]
  trigger: ReactNode
}

function unchanged(record: RecordItem, property: RecordProperty, value: unknown) {
  const saved = readRecordProperty(record, property)
  if (Object.is(value, saved)) return true
  if (property.key !== "field" || !Array.isArray(value)) return false
  const { field } = property
  const previous = field.type === "select" && field.multiple ? selectFieldValues(saved)
    : field.type === "relation" && field.relationCardinality === "many" && Array.isArray(saved) ? saved : undefined
  return !!previous && value.length === previous.length && value.every((id, index) => id === previous[index])
}

function PropertyEditor({ record, onSave, properties, trigger }: EditorProps) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<{ record: RecordItem; property: RecordProperty; value: unknown } | null>(null)
  const [error, setError] = useState<string>()
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const inputRef = useRef<HTMLFieldSetElement>(null)
  const activeProperty = edit?.property

  useEffect(() => {
    if (activeProperty) inputRef.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus()
  }, [activeProperty, open])

  function select(property: RecordProperty) {
    setEdit({ record, property, value: readRecordProperty(record, property) })
    setError(undefined)
    setConflict(false)
  }

  function changeOpen(next: boolean) {
    if (savingRef.current) return
    setOpen(next)
    setEdit(null)
    if (next && properties.length === 1) select(properties[0])
  }

  async function save() {
    if (!edit || savingRef.current || conflict) return
    if (edit.property.key === "title" && !String(edit.value ?? "").trim()) {
      setError("Title is required.")
      return
    }
    if (unchanged(edit.record, edit.property, edit.value)) {
      changeOpen(false)
      return
    }
    savingRef.current = true
    setSaving(true)
    setError(undefined)
    try {
      const result = await onSave(edit.record, recordPropertyUpdate(edit.record, edit.property, edit.value))
      if (result.error) {
        setError(result.error)
        setConflict(Boolean(result.conflict))
      } else {
        setOpen(false)
      }
    } catch {
      setError("Unable to save this property. Please try again.")
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" aria-label={edit ? `Edit ${edit.property.label}` : "Record properties"}
        className={cn("max-h-[min(70vh,36rem)] max-w-[calc(100vw-2rem)] space-y-3 overflow-auto p-3", edit?.property.key === "field" && edit.property.field.type === "table" && "w-[36rem]")}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement) || event.nativeEvent.isComposing) return
          const type = edit?.property.key === "field" ? edit.property.field.type : edit?.property.key
          if (type === "relation" || type === "table" || type === "select") return
          event.preventDefault()
          void save()
        }}>
        {edit ? (
          <>
            <p className="text-xs font-semibold text-muted-foreground">{edit.property.label}</p>
            <fieldset ref={inputRef} disabled={saving}>
              <RecordPropertyInput property={edit.property} value={edit.value} siteId={edit.record.site_id}
                onChange={value => setEdit({ ...edit, value })} />
            </fieldset>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => changeOpen(false)}>Cancel</Button>
              <Button size="sm" disabled={saving || conflict} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
            </div>
          </>
        ) : (
          <>
            <p className="px-2 text-xs font-semibold text-muted-foreground">Record properties</p>
            <div className="space-y-0.5">
              {properties.map(property => {
                const { text, chips } = propertyPresentation(property, readRecordProperty(record, property))
                return <Button key={property.key === "field" ? property.field.id : property.key} size="sm" variant="ghost"
                  className="flex w-full justify-between gap-3" onClick={() => select(property)}>
                  <span className="truncate">{property.label}</span>
                  <span className="truncate text-xs font-normal text-muted-foreground" title={text}>{chips ?? text}</span>
                </Button>
              })}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

function propertyPresentation(property: RecordProperty, value: unknown, relationLabel?: string) {
  if (property.key === "field" && property.field.type === "select") {
    if (property.field.multiple) {
      const values = selectFieldValues(value)
      return { text: values.join(", ") || "Empty", chips: values.length ? <RecordSelectChips field={property.field} values={values} /> : null }
    }
    if (typeof value === "string" && value !== "") return { text: value, chips: <RecordTableCellValue type="select" field={property.field} text={value} /> }
  }
  return { text: propertyText(property, value, relationLabel) }
}

function propertyText(property: RecordProperty, value: unknown, relationLabel?: string): string {
  const type = property.key === "field" ? property.field.type : property.key
  if (value == null || value === "") return "Empty"
  if (property.key === "field" && type === "relation") {
    const ids = relationValueIds(property.field, value)
    if (!ids.length) return "Empty"
    return relationLabel || (ids.length === 1 ? "Linked record" : `${ids.length} linked records`)
  }
  if (type === "date") return serializeRecordFieldDate(recordFieldDate(value)) || "Invalid date"
  if (type === "number" && property.key === "field" && typeof value === "number") {
    return formatRecordCurrency(value, property.field.currency) ?? String(value)
  }
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "row" : "rows"}`
  if (typeof value === "string" || typeof value === "number") return String(value)
  return "Invalid value"
}

interface CellProps {
  record: RecordItem; property: RecordProperty; onSave: SaveRecordProperty; onOpen?: () => void; relationLabel?: string; className?: string; children?: ReactNode
}

export function RecordPropertyCell(props: CellProps) {
  return props.property.key === "field" && props.property.field.type === "boolean"
    ? <RecordTableCheckbox {...props} /> : <EditablePropertyCell {...props} />
}

function EditablePropertyCell({ record, property, onSave, onOpen, relationLabel, className, children }: CellProps) {
  const saved = readRecordProperty(record, property)
  const { text, chips } = propertyPresentation(property, saved, relationLabel)
  const type = property.key === "field" ? property.field.type : property.key
  const many = property.key === "field" && type === "relation" && property.field.relationCardinality === "many"
  const [editing, setEditing] = useState(false)
  const CellIcon = ["select", "relation", "status", "boolean"].includes(type) ? ChevronDown : Pencil
  const [value, setValue] = useState<unknown>()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ message: string; retry?: { record: RecordItem; value: unknown } }>()
  const session = useRef<{ record: RecordItem; value: unknown } | null>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const suppressFocus = useRef(false)

  useLayoutEffect(() => {
    if (editing) {
      const editor = editorRef.current
      const picker = many ? editor?.querySelector<HTMLElement>("input:not(:disabled)") : null
      const control = picker ?? editor?.querySelector<HTMLElement>("input:not(:disabled), textarea, select, button:not(:disabled)")
      control?.focus()
    }
    else if (returnFocus.current) {
      returnFocus.current = false
      suppressFocus.current = true
      triggerRef.current?.focus()
      suppressFocus.current = false
    }
  }, [editing, many])

  function begin() {
    if (suppressFocus.current || session.current || saving) return
    const draft = failure?.retry ?? { record, value: readRecordProperty(record, property) }
    session.current = draft
    setFailure(undefined)
    setValue(draft.value)
    setEditing(true)
  }

  function change(next: unknown) {
    if (!session.current) return
    session.current = { ...session.current, value: next }
    setValue(next)
  }

  async function finish({ cancel = false, keyboard = false }: { cancel?: boolean; keyboard?: boolean } = {}) {
    const draft = session.current
    if (!draft) return
    session.current = null
    returnFocus.current = keyboard
    setEditing(false)
    if (cancel || record.record_can_edit === false || unchanged(draft.record, property, draft.value)) return
    if (property.key === "title" && !String(draft.value ?? "").trim()) {
      setFailure({ message: "Title is required.", retry: draft })
      return
    }
    setSaving(true)
    try {
      const result = await onSave(draft.record, recordPropertyUpdate(draft.record, property, draft.value))
      if (result.error) setFailure({ message: result.error, retry: result.conflict ? undefined : draft })
    } catch {
      setFailure({ message: "Unable to save this property. Focus the cell to retry.", retry: draft })
    } finally {
      setSaving(false)
    }
  }

  const readOnly = isKnownDemoSite(record.site_id) || record.record_can_edit === false
  const richText = typeof saved === "string" && saved !== "" && ["text", "description", "file"].includes(type)
  const display = children ?? chips ?? (richText ? <RecordTableCellValue type={type} text={saved} /> : text)
  const tooltip = richText || chips ? shortCellText(text) : text
  const actions = (onOpen || (!readOnly && !editing && !saving)) && (
    <span className={cn(
      "pointer-events-none absolute right-0 top-0 z-[1] flex h-8 items-center gap-1.5 rounded-r bg-gradient-to-r from-transparent via-card via-[1rem] to-card pl-5 pr-1.5 text-muted-foreground transition-opacity motion-reduce:transition-none",
      onOpen ? "[@media(hover:none)]:static [@media(hover:none)]:bg-none [@media(hover:none)]:p-0" : "[@media(hover:none)]:hidden",
      "peer-hover/cell:via-accent peer-hover/cell:to-accent [@media(hover:hover)]:opacity-0 peer-hover/cell:opacity-100 peer-focus-visible/cell:opacity-100",
      onOpen && "group-hover/record:opacity-100 group-focus-within/record:opacity-100",
      editing && "bg-none",
    )}>
      {!readOnly && !editing && !saving && <CellIcon aria-hidden className="size-3 shrink-0 [@media(hover:none)]:hidden" />}
      {onOpen && <OpenRecordButton title={record.title} onOpen={onOpen} alwaysVisible compactOnTouch
        className="pointer-events-auto w-16 [@media(hover:none)]:size-8 [@media(hover:none)]:p-0 [@media(hover:none)]:shadow-none [@media(hover:hover)]:pointer-events-none group-hover/record:pointer-events-auto group-focus-within/record:pointer-events-auto" />}
    </span>
  )

  return (
    <div className={cn("relative min-w-0", onOpen && "[@media(hover:none)]:grid [@media(hover:none)]:grid-cols-[minmax(0,1fr)_auto]")}>
      {readOnly ? (
        <span className={cn("block truncate", onOpen && "min-h-8 px-2 leading-8", className)} title={tooltip}>{display}</span>
      ) : editing ? (
        <div ref={editorRef} className={cn("min-w-0", onOpen && "[@media(hover:hover)]:pr-[4.5rem]")} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) void finish()
        }} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === "Escape") {
            event.preventDefault()
            void finish({ cancel: true, keyboard: true })
          } else if (event.key === "Enter" && !["relation", "table", "select", "status", "boolean"].includes(type)
            && (event.target instanceof HTMLInputElement || (event.target instanceof HTMLTextAreaElement && (event.metaKey || event.ctrlKey)))) {
            event.preventDefault()
            void finish({ keyboard: true })
          }
        }}>
          <RecordPropertyInput inline property={property} value={value} siteId={record.site_id} onChange={change}
            onChoose={next => { change(next); void finish({ keyboard: true }) }} />
        </div>
      ) : (
        <button ref={triggerRef} type="button" aria-label={`Edit ${property.label} for ${record.title}`} title={tooltip} aria-busy={saving}
          onFocus={begin} onClick={begin}
          className={cn("peer/cell flex min-h-8 w-full min-w-0 items-center gap-1 rounded px-2 text-left hover:bg-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary", className)}>
          <span className={cn("min-w-0 flex-1 truncate", !chips && !richText && text === "Empty" && "text-muted-foreground/65")}>{display}</span>
          {saving && <span role="status" className={cn("shrink-0 text-xs text-muted-foreground", onOpen && "[@media(hover:hover)]:mr-16")}>Saving…</span>}
        </button>
      )}
      {actions}
      {failure && <p role="alert" className="px-2 text-xs text-destructive">{failure.message}</p>}
    </div>
  )
}

export function RecordPropertiesButton({ record, onSave, includeMetadata = false, compact = false }: {
  record: RecordItem; onSave: SaveRecordProperty; includeMetadata?: boolean; compact?: boolean
}) {
  if (record.record_can_edit === false) return null
  const properties: RecordProperty[] = [descriptionProperty, ...(record.category?.template_fields ?? []).map(field => ({
    key: "field" as const, label: recordFieldLabel(field), field,
  }))]
  if (includeMetadata) properties.unshift({ key: "title", label: "Title" }, { key: "status", label: "Status" })
  return <PropertyEditor record={record} onSave={onSave} properties={properties} trigger={
    <Button size="sm" variant="ghost" aria-label={`Edit properties for ${record.title}`} title="Edit properties"
      className={cn("h-7 gap-1 px-2 text-xs font-medium text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 group-hover/record:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100", compact && "size-6 shrink-0 p-0")}
      onClick={event => event.stopPropagation()}>
      <Pencil className="size-3" aria-hidden /> {!compact && "Properties"}
    </Button>
  } />
}

export function OpenRecordButton({ title, onOpen, alwaysVisible = false, compactOnTouch = false, className }: { title: string; onOpen: () => void; alwaysVisible?: boolean; compactOnTouch?: boolean; className?: string }) {
  return <Button size="sm" variant="outline" aria-label={`Open record: ${title}`} title="Open record"
    className={cn("h-7 shrink-0 gap-1 px-2 text-xs shadow-sm", !alwaysVisible && "[@media(hover:hover)]:opacity-0 group-hover/record:opacity-100 group-focus-within/record:opacity-100", className)}
    onClick={event => { event.stopPropagation(); onOpen() }}>
    <ArrowUpRight className="size-3" aria-hidden /> <span className={cn(compactOnTouch && "[@media(hover:none)]:sr-only")}>Open</span>
  </Button>
}