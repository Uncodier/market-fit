import { useId, useState, type ReactElement } from "react"
import Link from "next/link"
import { Button } from "@/app/components/ui/button"
import { CardFooter } from "@/app/components/ui/card"
import { Input } from "@/app/components/ui/input"
import { NativeSelect } from "@/app/components/ui/native-select"
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover"
import { ArrowDown, ArrowUp, ArrowUpRight } from "@/app/components/ui/icons"
import { RecordSelectOptionsEditor } from "../../components/RecordSelectOptionsEditor"
import { basicCategoryPropertyTypes, type RecordCategoryPropertyChange, type SaveRecordCategoryProperty } from "../../lib/category-property-change"
import type { SelectColorSettings } from "../../lib/select-option-colors"
import { recordSelectOptionsError } from "../../lib/template-validation"

const types = { ...basicCategoryPropertyTypes, select: "Select" }
type FieldType = keyof typeof types
type EditTarget = { id: string; label: string; previousId?: string; nextId?: string }
type Draft = { target?: EditTarget; save: SaveRecordCategoryProperty }

interface Props {
  target?: EditTarget
  categoryId?: string
  scope: string
  disabled: boolean
  pending: boolean
  save: SaveRecordCategoryProperty
  commit: (save: SaveRecordCategoryProperty, change: RecordCategoryPropertyChange) => Promise<void>
  trigger: ReactElement
}

export function CategoryPropertyPopover({ target, categoryId, scope, disabled, pending, save, commit, trigger }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [name, setName] = useState("")
  const [fieldType, setFieldType] = useState<FieldType>("text")
  const [options, setOptions] = useState<SelectColorSettings>({ options: [] })
  const [error, setError] = useState("")
  const scopeId = useId(), typeId = useId()

  function changeOpen(open: boolean) {
    if (pending || (open && disabled)) return
    // Pin the version-bound save callback with the opening draft, not a later template refresh.
    setDraft(open ? { target, save } : null)
    setName(target?.label ?? "")
    setError("")
    setFieldType("text")
    setOptions({ options: [] })
  }

  async function submit(change: RecordCategoryPropertyChange) {
    if (!draft || pending || disabled) return
    setError("")
    try {
      await commit(draft.save, change)
      setDraft(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this category property. Review the category and try again.")
    }
  }

  function saveName() {
    const label = name.trim()
    if (!label) { setError("Enter a property name."); return }
    if (draft?.target) {
      if (label === draft.target.label) { changeOpen(false); return }
      void submit({ kind: "rename", fieldId: draft.target.id, label })
    } else if (fieldType === "select") {
      const issue = recordSelectOptionsError(options.options)
      if (issue) { setError(issue); return }
      void submit({ kind: "add", label, fieldType, ...options, options: options.options ?? [] })
    } else void submit({ kind: "add", label, fieldType })
  }

  const editing = draft?.target
  return <Popover open={!!draft} onOpenChange={changeOpen}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    {draft && <PopoverContent align="start" aria-label={editing ? `Edit category property: ${editing.label}` : "New category property"}
      aria-describedby={scopeId} className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
      <form className="flex max-h-[min(75dvh,36rem,var(--radix-popover-content-available-height))] flex-col"
        onSubmit={event => { event.preventDefault(); event.stopPropagation(); saveName() }}>
        <fieldset disabled={disabled || pending} className="min-h-0 min-w-0 space-y-3 overflow-y-auto p-3">
          <div>
            <p className="text-sm font-semibold">{editing ? "Edit category property" : "New category property"}</p>
            <p id={scopeId} className="mt-1 text-xs text-muted-foreground">{scope}</p>
          </div>
          <label className="block space-y-1 text-xs font-medium"><span>Property name</span>
            <Input value={name} maxLength={240} onChange={event => { setName(event.target.value); setError("") }}
              placeholder="e.g., Due date" className="h-9" />
          </label>
          {!editing && <>
            <div className="space-y-1"><label htmlFor={typeId} className="text-xs font-medium">Property type</label>
              <NativeSelect id={typeId} value={fieldType} className="h-9 border-input bg-background text-foreground"
                onChange={event => { setFieldType(event.target.value as FieldType); setError("") }}>
                {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </NativeSelect>
            </div>
            {fieldType === "select" && <RecordSelectOptionsEditor field={options} onChange={next => { setOptions(next); setError("") }} />}
          </>}
          {editing && (editing.previousId || editing.nextId) && <div className="flex gap-1 border-t pt-2">
            {([['before', 'up', editing.previousId, ArrowUp], ['after', 'down', editing.nextId, ArrowDown]] as const).map(([placement, direction, id, Icon]) =>
              <Button key={placement} type="button" size="sm" variant="ghost" className="gap-1 px-2 text-xs"
                disabled={!id || name.trim() !== editing.label} onClick={() => { if (id) void submit({ kind: "move", fieldId: editing.id, targetId: id, placement }) }}>
                <Icon aria-hidden className="size-3.5" /> Move {direction}
              </Button>)}
          </div>}
          {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
          {editing && categoryId && !pending && !disabled && <Link
            href={`/records?${new URLSearchParams({ category: categoryId, property: editing.id })}`}
            className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground underline hover:text-foreground">
            More property settings <ArrowUpRight aria-hidden className="size-3" />
          </Link>}
        </fieldset>
        <CardFooter role="group" aria-label="Property actions" className="shrink-0 justify-end gap-2 border-t bg-muted/30 p-3 [&_button]:!min-w-0">
          <Button type="button" variant="ghost" size="sm" disabled={disabled || pending} onClick={() => changeOpen(false)}>Cancel</Button>
          <Button type="submit" size="sm" disabled={disabled || pending}>{pending ? "Saving…" : editing ? "Save name" : "Add property"}</Button>
        </CardFooter>
      </form>
    </PopoverContent>}
  </Popover>
}