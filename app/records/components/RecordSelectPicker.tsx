import { useMemo } from "react"
import { RelationSelect } from "@/app/components/ui/relation-select"
import { selectFieldValues } from "../lib/field-values"
import type { SelectColorSettings } from "../lib/select-option-colors"
import { RecordSelectChip, RecordSelectChips } from "./RecordSelectChip"

export function RecordSelectPicker({ field, value, label, onChange, inline, className, hideLabel }: {
  field: SelectColorSettings; value: unknown; label: string; onChange: (value: string | string[] | null) => void
  inline?: boolean; className?: string; hideLabel?: boolean
}) {
  const selected = useMemo(() => typeof value === "string" && value !== "" ? { mode: "existing" as const, id: value, label: value } : null, [value])
  const values = useMemo(() => field.multiple ? selectFieldValues(value) : [], [field.multiple, value])
  const selectedIds = useMemo(() => new Set(values), [values])
  const options = useMemo(() => {
    // A saved option no longer in the template can still be seen and deselected.
    const ids = field.multiple ? [...new Set([...(field.options ?? []), ...values])] : (field.options ?? [])
    return ids.map(id => ({ id, label: id, labelContent: <RecordSelectChip field={field} value={id} /> }))
  }, [field, values])
  if (field.multiple) return <div className="space-y-1">
    {values.length > 0 && <RecordSelectChips field={field} values={values} />}
    <RelationSelect label={label} hideLabel={hideLabel} className={className} options={options}
      value={null} selectedIds={selectedIds} openOnFocus keepInputFocus allowCreate={false} placeholder="Select options…"
      onValueChange={choice => {
        if (choice?.mode !== "existing") return
        onChange(selectedIds.has(choice.id) ? values.filter(id => id !== choice.id) : [...values, choice.id])
      }} />
  </div>
  return <RelationSelect label={label} hideLabel={hideLabel} options={options} value={selected}
    showSelectedOptionLabel
    allowCreate={false} openOnFocus={inline} keepInputFocus={inline} className={className} placeholder={inline ? "Search options…" : "Empty"}
    onValueChange={choice => {
      if (!choice) onChange(null)
      else if (choice.mode === "existing" && field.options?.includes(choice.id)) onChange(choice.id)
    }} />
}