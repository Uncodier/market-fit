import { useMemo } from "react"
import { Input } from "@/app/components/ui/input"
import { RecordSelectPicker } from "./RecordSelectPicker"
import { StatusDot } from "@/app/components/documents/document-list"
import { Textarea } from "@/app/components/ui/textarea"
import { RelationSelect } from "@/app/components/ui/relation-select"
import { TableWidget } from "../[id]/components/TableWidget"
import { useRelationOptions } from "../hooks/useRelationOptions"
import { relationFieldTargetKey } from "../lib/relation-target"
import { relationValueIds } from "../lib/relation-values"
import { RecordManyRelationInput } from "./RecordManyRelationInput"
import { RecordMemberLinkNotice } from "./RecordMemberLinkNotice"
import { recordFieldDate, serializeRecordFieldDate } from "../lib/field-values"
import type { ValidatedTemplateField } from "../lib/template-validation"
import type { RecordProperty } from "../lib/record-properties"
import { useUserData } from "@/app/hooks/use-user-data"
import { RecordMemberAvatar } from "./RecordMemberAvatar"
import { useLocalization } from "@/app/context/LocalizationContext"
import { recordStatusLabel, recordStatusOptions } from "../lib/record-status"

interface InputProps {
  property: RecordProperty
  value: unknown
  onChange: (value: unknown) => void
  siteId: string
  inline?: boolean
  onChoose?: (value: unknown) => void
}

function RelationInput({ field, value, label, siteId, onChange, inline }: {
  field: ValidatedTemplateField; value: unknown; label: string; siteId: string; onChange: InputProps["onChange"]; inline?: boolean
}) {
  const target = relationFieldTargetKey(field)
  const ids = relationValueIds(field, value)
  const many = field.relationCardinality === "many"
  const singleId = many ? undefined : ids[0]
  const { relationOptions, relationErrors, handleSearchChange } = useRelationOptions([field], siteId, ids)
  const options = relationOptions[target] || []
  const selectedLabel = options.find(option => option.id === singleId)?.label
  const isMember = target === "team_member"
  const { userData } = useUserData(isMember && singleId && selectedLabel ? [singleId] : [], siteId)
  const selected = useMemo(() => singleId ? { mode: "existing" as const, id: singleId, label: selectedLabel || "Linked record" } : null,
    [singleId, selectedLabel])
  return (
    <>
      {many ? <RecordManyRelationInput label={label} ids={ids} options={options}
        onChange={onChange} onSearchChange={query => handleSearchChange(target, query)} /> : <RelationSelect
        label={label}
        keepInputFocus={inline}
        openOnFocus={inline}
        className={inline ? "h-8" : undefined}
        value={selected}
        selectedAdornment={isMember && singleId ? <RecordMemberAvatar name={selectedLabel} src={userData[singleId]?.avatar_url} /> : undefined}
        options={options}
        onValueChange={choice => { if (!choice || choice.mode === "existing") onChange(choice?.id ?? null) }}
        onSearchChange={query => handleSearchChange(target, query)}
        allowCreate={false}
        placeholder="Empty"
      />}
      {relationErrors[target] && <p role="alert" className="text-xs text-destructive">{relationErrors[target]}</p>}
      {isMember && many && <RecordMemberLinkNotice many />}
    </>
  )
}

export function RecordPropertyInput({ property, value, onChange, siteId, inline, onChoose }: InputProps) {
  const { t } = useLocalization()
  const field = property.key === "field" ? property.field : undefined
  const type = field?.type ?? property.key
  const text = typeof value === "string" ? value : ""
  const label = property.label
  const inputClass = inline ? "h-8 px-2" : undefined

  if (type === "relation" && field) return <RelationInput {...{ field, label, siteId, inline, value }}
    onChange={field.relationCardinality === "many" ? onChange : onChoose ?? onChange} />
  if (type === "table") return <TableWidget value={Array.isArray(value) ? value : []} onChange={onChange} />
  if (type === "description") return <Textarea aria-label={label} value={text} onChange={event => onChange(event.target.value)} />
  if (type === "select" && field) return <RecordSelectPicker field={field} label={label} value={value} inline={inline}
    className={inline ? "h-8" : undefined} onChange={field.multiple ? onChange : onChoose ?? onChange} />
  if (type === "status" || type === "boolean") {
    const current = type === "boolean" ? (typeof value === "boolean" ? String(value) : "") : text
    const choices = type === "status" ? recordStatusOptions(current) : ["true", "false"]
    const options = [...new Set(current && !choices.includes(current) ? [current, ...choices] : choices)]
    const optionLabel = (option: string) => type === "boolean" ? option === "true" ? "Yes" : "No"
      : type === "status" ? recordStatusLabel(option, t) : option
    if (inline) {
      const menuOptions = options.map(id => {
        const label = optionLabel(id)
        return { id, label, labelContent: type === "status" ? <StatusDot chip status={id} label={label} /> : undefined }
      })
      return <RelationSelect label={label} options={menuOptions} value={current ? { mode: "existing", id: current, label: optionLabel(current) } : null}
        openOnFocus keepInputFocus allowCreate={false} clearable={type !== "status"} placeholder="Search options…" className="h-8"
        onValueChange={choice => {
          if (!choice || choice.mode === "existing") (onChoose ?? onChange)(!choice ? null : type === "boolean" ? choice.id === "true" : choice.id)
        }} />
    }
    return (
      <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" aria-label={label} value={current}
        onChange={event => onChange(!event.target.value ? null : type === "boolean" ? event.target.value === "true" : event.target.value)}>
        <option value="" disabled={type === "status"}>Empty</option>
        {options.map(option => <option key={option} value={option}>{optionLabel(option)}</option>)}
      </select>
    )
  }
  if (type === "number") {
    return <Input className={inputClass} aria-label={label} type="number" step="any" value={typeof value === "number" ? value : ""}
      onChange={event => onChange(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} />
  }
  if (type === "date") {
    return <Input className={inputClass} aria-label={label} type="date" value={serializeRecordFieldDate(recordFieldDate(value)) ?? ""}
      onChange={event => onChange(event.target.value || null)} />
  }
  return <Input className={inputClass} aria-label={label} value={text} placeholder={type === "file" ? "File URL" : "Empty"}
    maxLength={type === "title" ? 2000 : field?.maxLength} onChange={event => onChange(event.target.value)} />
}