import { useId, useLayoutEffect, useRef } from "react"
import { Button } from "@/app/components/ui/button"
import { PlusCircle, Trash2 } from "@/app/components/ui/icons"
import { Textarea } from "@/app/components/ui/textarea"

export function RecordSelectOptionsEditor({ options, onChange }: {
  options: string[]
  onChange: (options: string[]) => void
}) {
  const id = useId()
  const inputs = useRef<(HTMLTextAreaElement | null)[]>([])
  const addButton = useRef<HTMLButtonElement>(null)
  const focusIndex = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (focusIndex.current === null) return
    const target = inputs.current[focusIndex.current] ?? addButton.current
    target?.focus()
    focusIndex.current = null
  }, [options.length])

  function addOption() {
    focusIndex.current = options.length
    onChange([...options, ""])
  }

  function removeOption(index: number) {
    focusIndex.current = Math.min(index, options.length - 2)
    onChange(options.filter((_, i) => i !== index))
  }

  return (
    <div role="group" aria-labelledby={id} aria-describedby={`${id}-hint`} className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span id={id} className="text-sm font-semibold">Options</span>
        <Button ref={addButton} type="button" size="sm" variant="outline" onClick={addOption}>
          <PlusCircle aria-hidden className="mr-2 h-4 w-4" /> Add Option
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        Enter one option per box. Commas, spaces and capitalization are kept. Blank options and exact duplicates cannot be saved.
      </p>
      {options.map((option, index) => (
        <div key={index} className="flex items-center gap-2">
          <Textarea aria-label={`Option ${index + 1}`} rows={1} className="min-h-10 min-w-0"
            ref={node => { inputs.current[index] = node }} value={option}
            onChange={event => onChange(options.map((value, i) => i === index ? event.target.value : value))} />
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