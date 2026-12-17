import { useRef } from "react"
import { Badge } from "@/app/components/ui/badge"
import { X } from "@/app/components/ui/icons"
import { RelationSelect, type RelationSelectOption } from "@/app/components/ui/relation-select"
import { MAX_RELATION_IDS } from "../lib/relation-values"

export function RecordManyRelationInput({ label, ids, options, onChange, onSearchChange, disabled, hideLabel }: {
  label: string
  hideLabel?: boolean
  ids: string[]
  options: RelationSelectOption[]
  onChange: (ids: string[]) => void
  onSearchChange?: (query: string) => void
  disabled?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const selected = new Set(ids.map(id => id.toLowerCase()))
  const names = new Map(options.map(option => [option.id.toLowerCase(), option.label]))
  const full = ids.length >= MAX_RELATION_IDS
  return <div ref={container} className="space-y-1.5">
    {ids.length > 0 && <ul aria-label={`${label} links`} className="flex flex-wrap gap-1">
      {ids.map(id => {
        const name = names.get(id.toLowerCase()) || id
        return <li key={id} className="max-w-full"><Badge variant="secondary" className="max-w-full gap-1">
          <span className="truncate">{name}</span>
          <button type="button" disabled={disabled} aria-label={`Remove ${name} from ${label}`}
            onClick={() => {
              onChange(ids.filter(existing => existing !== id))
              requestAnimationFrame(() => container.current?.querySelector("input")?.focus())
            }}>
            <X className="size-3" aria-hidden />
          </button>
        </Badge></li>
      })}
    </ul>}
    <RelationSelect label={label} hideLabel={hideLabel} options={options.filter(option => !selected.has(option.id.toLowerCase()))}
      allowCreate={false} clearAfterSelect openOnFocus keepInputFocus value={null} placeholder="Add a link…" disabled={disabled || full}
      onSearchChange={onSearchChange} onValueChange={value => {
        if (!disabled && !full && value?.mode === "existing" && !selected.has(value.id.toLowerCase())) {
          onChange([...ids, value.id])
          onSearchChange?.("")
        }
      }} />
    {full && <p className="text-xs text-muted-foreground">Limit of {MAX_RELATION_IDS} links reached.</p>}
  </div>
}