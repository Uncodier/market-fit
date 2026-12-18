import { useRef, useState } from "react"
import { Checkbox } from "@/app/components/ui/checkbox"
import { X } from "@/app/components/ui/icons"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import type { RecordItem } from "../actions"
import { readRecordProperty, recordPropertyUpdate, type RecordProperty, type SaveRecordProperty } from "../lib/record-properties"

export function RecordTableCheckbox({ record, property, onSave }: {
  record: RecordItem; property: RecordProperty; onSave: SaveRecordProperty
}) {
  const saved = readRecordProperty(record, property)
  const readOnly = isKnownDemoSite(record.site_id) || record.record_can_edit === false
  const lock = useRef(false)
  const [pending, setPending] = useState<boolean | null>()
  const [error, setError] = useState<string>()
  const busy = pending !== undefined
  const value = busy ? pending : saved
  const defined = typeof value === "boolean"
  const label = `${property.label} for ${record.title}`

  async function save(next: boolean | null) {
    if (lock.current || readOnly || next === saved) return
    lock.current = true
    setPending(next)
    setError(undefined)
    try {
      const result = await onSave(record, recordPropertyUpdate(record, property, next))
      if (result.error) setError(result.error)
    } catch {
      setError("Unable to save this property. Please try again.")
    } finally {
      lock.current = false
      setPending(undefined)
    }
  }

  return <div className="group/check px-2">
    <div className="flex min-h-8 items-center gap-2">
      <Checkbox aria-label={label} title={defined ? value ? "Yes" : "No" : "Empty"} checked={defined ? value : "indeterminate"}
        disabled={readOnly} aria-disabled={busy || readOnly} aria-busy={busy} onCheckedChange={next => void save(next === true)}
        className="relative size-4 data-[state=indeterminate]:after:absolute data-[state=indeterminate]:after:inset-x-0.5 data-[state=indeterminate]:after:top-1/2 data-[state=indeterminate]:after:border-t-2 [&[data-state=indeterminate]>span]:invisible" />
      {!readOnly && defined && <button type="button" aria-label={`Clear ${label}`} title="Clear value" disabled={busy}
        className="inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-muted [@media(hover:hover)]:opacity-0 group-hover/check:opacity-100 group-focus-within/check:opacity-100"
        onClick={() => void save(null)}><X size={12} /></button>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>
}