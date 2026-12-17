import { useId, useLayoutEffect, useRef } from "react"
import { Button } from "@/app/components/ui/button"
import { PlusCircle, Trash2 } from "@/app/components/ui/icons"
import { Label } from "@/app/components/ui/label"
import { Switch } from "@/app/components/ui/switch"
import { Textarea } from "@/app/components/ui/textarea"
import { ColorInput } from "@/app/components/ui/color-input"
import { MAX_SELECT_OPTIONS, newOptionColor, selectOptionRows, type OptionColor, type SelectColorSettings } from "../lib/select-option-colors"

export function RecordSelectOptionsEditor<T extends SelectColorSettings>({ field, onChange }: {
  field: T
  onChange: (field: T) => void
}) {
  const rows = selectOptionRows(field)
  const id = useId()
  const inputs = useRef<(HTMLTextAreaElement | null)[]>([])
  const addButton = useRef<HTMLButtonElement>(null)
  const focusIndex = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (focusIndex.current === null) return
    const target = inputs.current[focusIndex.current] ?? addButton.current
    target?.focus()
    focusIndex.current = null
  }, [rows.length])

  function change(next: OptionColor[]) {
    onChange({ ...field, options: next.map(row => row.value), optionColors: next })
  }

  function setMultiple(enabled: boolean) {
    const next = { ...field }
    if (enabled) next.multiple = true
    else delete next.multiple
    onChange(next)
  }

  function addOption() {
    focusIndex.current = rows.length
    change([...rows, { value: "", color: newOptionColor(rows) }])
  }

  function removeOption(index: number) {
    focusIndex.current = Math.min(index, rows.length - 2)
    change(rows.filter((_, i) => i !== index))
  }

  return (
    <div role="group" aria-labelledby={id} aria-describedby={`${id}-hint`} className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span id={id} className="text-sm font-semibold">Options</span>
        <Button ref={addButton} type="button" size="sm" variant="outline" disabled={rows.length >= MAX_SELECT_OPTIONS} onClick={addOption}>
          <PlusCircle aria-hidden className="mr-2 h-4 w-4" /> Add Option
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`${id}-multiple`}>Allow multiple selections</Label>
        <Switch id={`${id}-multiple`} checked={field.multiple === true} onCheckedChange={setMultiple} />
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        Enter one option per box. Select its swatch to change its color. Commas, spaces and capitalization are kept. Blank options and exact duplicates cannot be saved.
      </p>
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2">
          <ColorInput aria-label={`Color for option ${index + 1}`} title={`Color for option ${index + 1}`}
            value={row.color} showHexValue={false}
            onChange={event => change(rows.map((item, i) => i === index ? { ...item, color: event.target.value } : item))} />
          <Textarea aria-label={`Option ${index + 1}`} rows={1} className="min-h-10 min-w-0"
            ref={node => { inputs.current[index] = node }} value={row.value}
            onChange={event => change(rows.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} />
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove option ${index + 1}`}
            className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => removeOption(index)}>
            <Trash2 aria-hidden className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </div>
  )
}