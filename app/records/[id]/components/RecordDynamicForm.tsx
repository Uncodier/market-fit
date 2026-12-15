import React, { useId, useMemo } from "react"
import { Input } from "@/app/components/ui/input"
import { Textarea } from "@/app/components/ui/textarea"
import { DatePicker } from "@/app/components/ui/date-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { RelationSelect } from "@/app/components/ui/relation-select"
import { Button } from "@/app/components/ui/button"
import { cn } from "@/lib/utils"
import { 
  ImageIcon, 
  Type, 
  AlignLeft, 
  Hash, 
  CalendarIcon, 
  List, 
  CheckSquare, 
  MapPin, 
  LinkIcon, 
  TableRows,
  Activity,
  X,
} from "@/app/components/ui/icons"
import { AIFieldPreview } from "./AIFieldPreview"
import { TableWidget } from "./TableWidget"
import { useSite } from "@/app/context/SiteContext"
import type { RecordCategory, RecordItem } from "../../actions"
import { RecordSelectOptionsDialog } from "./RecordSelectOptionsDialog"
import { useRelationOptions } from "./use-relation-options"
import { useUserData } from "@/app/hooks/use-user-data"
import { useLocalization } from "@/app/context/LocalizationContext"
import { recordStatusLabel, recordStatusOptions } from "../../lib/record-status"
import { RecordMemberAvatar } from "../../components/RecordMemberAvatar"
import { relationFieldTargetKey } from "../../lib/relation-target"
import { recordSelectedRelationIds, relationValueIds } from "../../lib/relation-values"
import { RecordManyRelationInput } from "../../components/RecordManyRelationInput"
import { RecordMemberLinkNotice } from "../../components/RecordMemberLinkNotice"
import { recordFieldDate, recordFieldLabel, recordScalarFieldValue, serializeRecordFieldDate } from "../../lib/field-values"
import { formatRecordCurrency } from "../../lib/record-field-presentation"
import styles from "./record-dynamic-form.module.css"

const inlineControlClass = "w-full bg-transparent border-0 hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-primary/30 focus-visible:bg-muted/30 shadow-none px-2 h-8 rounded-md"
const inlinePickerClass = cn(inlineControlClass, "justify-start [&>div:first-child]:flex-initial")
const wrappingTextClass = cn(inlineControlClass, "h-auto min-h-8 resize-y py-1.5 [overflow-wrap:anywhere] supports-[field-sizing:content]:resize-none supports-[field-sizing:content]:[field-sizing:content]")
const fieldLabelClass = "flex min-w-0 items-start gap-2 px-2 pt-1.5 text-sm text-muted-foreground"
const fieldIconClass = "mt-0.5 shrink-0 text-muted-foreground/60"

interface RecordDynamicFormProps {
  fields: any[]
  formData: Record<string, any>
  relationsData: Record<string, any>
  title: string
  status: string
  record: RecordItem
  onTitleChange: (title: string) => void
  onChange: (field: string, value: any, type: "field" | "relation") => void
  onStatusChange: (status: string) => void
  onCategorySaved?: (category: RecordCategory) => void
}

export function RecordDynamicForm({ fields, formData, relationsData, title, status, record, onTitleChange, onChange, onStatusChange, onCategorySaved }: RecordDynamicFormProps) {
  const titleId = useId()
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const selectedRelationIds = useMemo(
    () => recordSelectedRelationIds(fields, relationsData),
    [fields, relationsData],
  )
  const { relationOptions, relationErrors, handleSearchChange } = useRelationOptions(
    fields,
    record.site_id === currentSite?.id ? record.site_id : undefined,
    selectedRelationIds,
  )
  const visibleMembers = new Set(relationOptions.team_member?.map(option => option.id))
  const { userData } = useUserData(record.site_id === currentSite?.id
    ? fields.filter(field => field.type === "relation" && field.relationTarget === "team_member" && field.relationCardinality !== "many")
      .flatMap(field => relationValueIds(field, relationsData[field.name])).filter(id => visibleMembers.has(id))
    : [])
  
  const renderField = (field: any) => {
    const value = recordScalarFieldValue(field.type, formData[field.name])
    
    switch (field.type) {
      case "text":
        return (
          <div className="w-full">
            <Textarea rows={1}
              aria-label={recordFieldLabel(field)}
              value={value || ""}
              onChange={(e) => onChange(field.name, e.target.value, "field")}
              placeholder="Empty"
              className={wrappingTextClass}
            />
            {field.aiPreview?.enabled && (
              <div className="flex flex-col gap-2 pt-1 px-2">
                <AIFieldPreview 
                  promptTemplate={field.aiPreview.promptTemplate}
                  value={value}
                  fieldName={field.name}
                />
              </div>
            )}
          </div>
        )
      
      case "description":
        return (
          <div className="w-full py-1">
            <Textarea 
              aria-label={recordFieldLabel(field)}
              value={value || ""}
              onChange={(e) => onChange(field.name, e.target.value, "field")}
              placeholder="Empty"
              className="min-h-[80px] bg-transparent border-0 hover:bg-muted/30 focus-visible:ring-1 focus-visible:ring-primary/30 focus-visible:bg-transparent shadow-none px-2 rounded-md resize-y"
            />
            {field.aiPreview?.enabled && (
              <div className="flex flex-col gap-2 pt-1 px-2">
                <AIFieldPreview 
                  promptTemplate={field.aiPreview.promptTemplate}
                  value={value}
                  fieldName={field.name}
                />
              </div>
            )}
          </div>
        )
      
      case "number": {
        const formattedAmount = formatRecordCurrency(value, field.currency)
        return (
          <div className="w-full">
            <Input
              type="number"
              aria-label={recordFieldLabel(field)}
              value={value ?? ""}
              required={field.required}
              min={field.min}
              max={field.max}
              step="any"
              onChange={(e) => onChange(field.name, e.target.value ? Number(e.target.value) : null, "field")}
              placeholder={formatRecordCurrency(0, field.currency) ?? "0"}
              className={cn(inlineControlClass, styles.numberInput, "tabular-nums")}
            />
            {formattedAmount && <p className="px-2 text-xs tabular-nums text-muted-foreground">{formattedAmount}</p>}
          </div>
        )
      }

      case "location":
        return (
          <Textarea rows={1}
            aria-label={recordFieldLabel(field)}
            value={value || ""}
            onChange={(e) => onChange(field.name, e.target.value, "field")}
            placeholder="Empty"
            className={wrappingTextClass}
          />
        )

      case "date":
        return (
          <div className="w-full flex items-center">
            <DatePicker 
              date={recordFieldDate(value)}
              setDate={(date) => onChange(field.name, serializeRecordFieldDate(date), "field")}
              className={inlinePickerClass}
              placeholder="Empty"
            />
            {field.id === record.category?.primary_date_field_id && !field.required && value != null && value !== "" && (
              <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0"
                aria-label={`Clear ${recordFieldLabel(field)}`} onClick={() => onChange(field.name, null, "field")}>
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )

      case "select":
        return (
          <div className="w-full flex items-center">
            <RelationSelect
              label={recordFieldLabel(field)}
              options={(field.options || []).map((opt: string) => ({ id: opt, label: opt }))}
              value={value ? { mode: "existing", id: value, label: value } : null}
              onValueChange={(val) => {
                if (!val) {
                  onChange(field.name, null, "field")
                } else if (val.mode === "existing" && field.options?.includes(val.id)) {
                  onChange(field.name, val.id, "field")
                }
              }}
              allowCreate={false}
              placeholder="Empty"
              className={inlineControlClass}
            />
            {onCategorySaved && record.category && currentSite?.id === record.category.site_id &&
              <RecordSelectOptionsDialog category={record.category} field={field} onSaved={onCategorySaved} />}
          </div>
        )

      case "boolean":
        return (
          <Select
            value={value === true ? "true" : value === false ? "false" : "unset"}
            onValueChange={(value) => onChange(field.name, value === "unset" ? null : value === "true", "field")}
          >
            <SelectTrigger aria-label={recordFieldLabel(field)} className={inlinePickerClass}>
              <SelectValue placeholder="Not set" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unset" disabled={field.required}>Not set</SelectItem>
              <SelectItem value="true">Yes</SelectItem>
              <SelectItem value="false">No</SelectItem>
            </SelectContent>
          </Select>
        )

      case "relation":
        const target = relationFieldTargetKey(field)
        const options = relationOptions[target] || []
        const ids = relationValueIds(field, relationsData[field.name])
        const selectedId = ids[0]
        const selectedOption = options.find(o => o.id === selectedId)
        
        return (
          <div className="w-full flex flex-col">
            {field.relationCardinality === "many" ? <RecordManyRelationInput
              label={recordFieldLabel(field)} ids={ids} options={options}
              onSearchChange={query => handleSearchChange(target, query)}
              onChange={next => onChange(field.name, next, "relation")}
            /> : <RelationSelect
              label={recordFieldLabel(field)}
              options={options}
              value={selectedId ? { mode: "existing", id: selectedId,
                label: selectedOption?.label || (target === "team_member" ? "Team member" : selectedId) } : null}
              selectedAdornment={target === "team_member" && selectedId
                ? <RecordMemberAvatar name={selectedOption?.label} src={userData[selectedId]?.avatar_url} /> : undefined}
              onSearchChange={(q) => handleSearchChange(target, q)}
              onValueChange={(val) => {
                if (!val) {
                  onChange(field.name, null, "relation")
                  return
                }
                
                if (val.mode === "existing") {
                  onChange(field.name, val.id, "relation")
                  return
                }
              }}
              allowCreate={false}
              placeholder="Empty"
              className={inlineControlClass}
            />}
            {relationErrors[target] && <p role="alert" className="px-2 text-xs text-destructive">{relationErrors[target]}</p>}
            {target === "team_member" && field.relationCardinality === "many" && <RecordMemberLinkNotice many />}
          </div>
        )
      
      case "file":
        return (
          <div className="flex items-center gap-2 px-2 py-1 w-full">
            {value ? (
              <div className="flex items-center gap-2 max-w-full">
                <a href={value} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline truncate">
                  {typeof value === 'string' ? value.split('/').pop() : 'Attached file'}
                </a>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-muted-foreground" onClick={() => onChange(field.name, "", "field")}>×</Button>
              </div>
            ) : (
              <>
                <Button variant="ghost" size="sm" className="h-8 text-muted-foreground hover:text-foreground hover:bg-muted/30" onClick={() => document.getElementById(`upload-${field.id}`)?.click()}>
                  <ImageIcon className="h-4 w-4 mr-2" /> Add file
                </Button>
                <Input 
                  placeholder="Or URL..." 
                  value={value || ""}
                  onChange={(e) => onChange(field.name, e.target.value, "field")}
                  className="bg-transparent border-0 hover:bg-muted/30 focus-visible:ring-1 focus-visible:ring-primary/30 shadow-none px-2 h-8 rounded-md flex-1 min-w-0"
                />
              </>
            )}
          </div>
        )
      
      case "table":
        return (
          <div className="w-full pt-1 px-2 pb-2">
            <TableWidget 
              value={Array.isArray(value) ? value : []}
              onChange={(data) => onChange(field.name, data, "field")}
            />
          </div>
        )

      default:
        return null
    }
  }

  const getFieldIcon = (type: string) => {
    switch (type) {
      case 'text': return <Type className="h-3.5 w-3.5" />
      case 'description': return <AlignLeft className="h-3.5 w-3.5" />
      case 'number': return <Hash className="h-3.5 w-3.5" />
      case 'date': return <CalendarIcon className="h-3.5 w-3.5" />
      case 'select': return <List className="h-3.5 w-3.5" />
      case 'boolean': return <CheckSquare className="h-3.5 w-3.5" />
      case 'location': return <MapPin className="h-3.5 w-3.5" />
      case 'relation': return <LinkIcon className="h-3.5 w-3.5" />
      case 'file': return <ImageIcon className="h-3.5 w-3.5" />
      case 'table': return <TableRows className="h-3.5 w-3.5" />
      default: return <Type className="h-3.5 w-3.5" />
    }
  }

  return (
    <div className={cn(styles.form, "border-b border-border/30 pb-4")}>
      <div className={cn(styles.fields, "gap-y-0.5")}>
        <div className={styles.row}>
          <label htmlFor={titleId} className={fieldLabelClass}>
            <span aria-hidden="true" className={fieldIconClass}><Type className="h-3.5 w-3.5" /></span>
            <span>Title</span>
          </label>
          <Input id={titleId} value={title} onChange={event => onTitleChange(event.target.value)}
            placeholder="Untitled record" className={inlineControlClass} />
        </div>
        <div className={styles.row}>
          <div className={fieldLabelClass}>
            <span aria-hidden="true" className={fieldIconClass}><Activity className="h-3.5 w-3.5" /></span>
            <span>Status</span>
          </div>
          <div className="min-w-0">
            <Select value={status} onValueChange={onStatusChange}>
              <SelectTrigger aria-label="Record status" className={inlinePickerClass}>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                {recordStatusOptions(status).map(option => (
                  <SelectItem key={option} value={option}>{recordStatusLabel(option, t)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {fields.map(field => {
          const label = recordFieldLabel(field)
          const isFullWidth = field.type === "description" || field.type === "table"
          return (
            <div key={field.id} role="group" aria-label={label} className={cn(isFullWidth ? "pt-2" : styles.row, "min-w-0")}>
              <div className={fieldLabelClass}>
                <span aria-hidden="true" className={fieldIconClass}>{getFieldIcon(field.type)}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {label}{field.required && <span aria-hidden="true">{"\u00a0*"}</span>}
                  {field.type === "date" && field.id === record?.category?.primary_date_field_id && (
                    <span className="block text-[10px] text-muted-foreground">Primary date for Insights</span>
                  )}
                </span>
              </div>
              <div className="min-w-0">{renderField(field)}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}