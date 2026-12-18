"use client"

import { useScopedPreviewState } from "../hooks/useScopedPreviewState"
import { relationValueIds } from "../lib/relation-values"
import { buildPreviewRequests, fetchPreviewBatches, fieldPreviewKey } from "../lib/entity-preview-request"
import { useSite } from "@/app/context/SiteContext"
import React, { useMemo, useEffect } from "react"
import { Table, TableBody, TableCell, TableFooter, TableHeader, TableRow } from "@/app/components/ui/table"
import { ToolbarIconButton } from "@/app/components/ui/toolbar-icon-button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Pagination } from "@/app/components/ui/pagination"
import { ChevronDown, Plus } from "@/app/components/ui/icons"
import { type RecordCategory, type RecordItem, resolveRelationsForSidebar } from "../actions"
import { format } from "date-fns"
import { cn } from "@/lib/utils"
import { useLocalization } from "@/app/context/LocalizationContext"
import { DocumentListHead, StatusDot, documentListShellClassName } from "@/app/components/documents/document-list"
import { Checkbox } from "@/app/components/ui/checkbox"
import { groupTableRecords, type RecordGrouping } from "../lib/table-record-order"
import { recordStatusGroup, recordStatusLabel } from "../lib/record-status"
import { recordFieldLabel } from "../lib/field-values"
import { visibleRecordFields } from "../lib/field-visibility"
import { descriptionProperty, statusProperty, titleProperty, type SaveRecordProperty } from "../lib/record-properties"
import type { ValidatedTemplateField } from "../lib/template-validation"
import { RecordPropertyCell } from "./RecordPropertyEditor"
import { RecordsTableProperties, type SaveTableProperty } from "./RecordsTableProperties"
import { useUserData } from "@/app/hooks/use-user-data"
import { RecordMemberAvatar } from "./RecordMemberAvatar"
import { RecordRowGeneratedAvatar } from "./RecordTableCellValue"

const NO_FIELDS: ValidatedTemplateField[] = []
export const RECORDS_TABLE_PAGE_SIZES = [20, 50] as const

interface RecordsTableProps {
  records: RecordItem[]
  currentPage: number
  itemsPerPage: number
  totalRecords: number
  onPageChange: (page: number) => void
  onItemsPerPageChange: (value: string) => void
  onRecordClick: (record: RecordItem) => void
  onAddRow?: () => void
  isAddingRow?: boolean
  onSaveProperty: SaveRecordProperty
  activeCategory?: RecordCategory
  categories: RecordCategory[]
  onAddProperty: SaveTableProperty
  onManageProperties: (category: RecordCategory, fieldId?: string) => void
  onViewCategory: (category: RecordCategory) => void
  selectedRecords: Set<string>
  onToggleRecordSelection: (recordId: string) => void
  groupBy?: RecordGrouping
  onTableFocus?: () => void
}

export function RecordsTable({
  records,
  currentPage,
  itemsPerPage,
  totalRecords,
  onPageChange,
  onItemsPerPageChange,
  onRecordClick,
  onAddRow,
  isAddingRow = false,
  onSaveProperty,
  activeCategory,
  categories,
  onAddProperty,
  onManageProperties,
  onViewCategory,
  selectedRecords,
  onToggleRecordSelection,
  groupBy = "status",
  onTableFocus,
}: RecordsTableProps) {
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const totalPages = Math.ceil(totalRecords / itemsPerPage)
  const indexOfFirstItem = (currentPage - 1) * itemsPerPage
  // Headers and cells share the saved template order, not the order of row values.
  const fields = useMemo(() => visibleRecordFields(activeCategory?.template_fields ?? NO_FIELDS), [activeCategory])
  const categoriesById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories])
  const hasPropertiesHeader = categories.length > 0 || Boolean(activeCategory)
  const columnCount = 4 + fields.length + Number(!activeCategory) + Number(hasPropertiesHeader)

  const missing = t('collectionGrouping.missing')
  const { groupedRecords, groupKeys, groupLabels } = useMemo(() => groupTableRecords(records, groupBy, missing), [records, groupBy, missing])

  const [resolvedNames, setResolvedNames] = useScopedPreviewState<Record<string, string>>(currentSite?.id, {})
  const [relationLabels, setRelationLabels] = useScopedPreviewState<Record<string, string>>(currentSite?.id, {})
  const relationRequests = JSON.stringify(records.flatMap(record => record.site_id === currentSite?.id
    ? buildPreviewRequests(fields, record.relations || {}) : []))
  const { userData } = useUserData(Object.keys(relationLabels)
    .filter(key => key.startsWith("team_member:"))
    .map(key => key.slice("team_member:".length)))

  useEffect(() => {
    let active = true
    setRelationLabels({})
    if (currentSite?.id && relationRequests !== "[]") {
      fetchPreviewBatches(JSON.parse(relationRequests), currentSite.id, resolveRelationsForSidebar)
        .then(labels => { if (active) setRelationLabels(labels) })
        .catch(console.error)
    }
    return () => { active = false }
  }, [currentSite?.id, relationRequests, setRelationLabels])

  useEffect(() => {
    let active = true
    setResolvedNames({})
    if (currentSite?.id && groupBy === "team_member") {
      const idsToResolve = groupKeys.filter(k => k !== "unassigned")
      if (idsToResolve.length > 0) {
        fetchPreviewBatches([{ target: 'team_member', ids: idsToResolve }], currentSite.id, resolveRelationsForSidebar)
          .then(names => { if (active) setResolvedNames(names) })
          .catch(console.error)
      }
    }
    return () => { active = false }
  }, [currentSite?.id, groupBy, groupKeys, setResolvedNames])

  const createdAtLabel = t("records.table.createdAt") || "Created At"
  const notesProperty = { ...descriptionProperty, label: t("records.table.notes") || "Notes" }

  return (
    <div className={documentListShellClassName("min-w-full overflow-clip")} onFocusCapture={onTableFocus}
      style={{ width: (activeCategory ? 832 : 992) + fields.length * 176 + (hasPropertiesHeader ? 48 : 0) + 2 }}>
      <Table scrollable={false}>
        <TableHeader className="bg-card">
          <TableRow className="hover:bg-transparent">
            <DocumentListHead className="w-72 truncate pl-4">{t("records.table.title") || "Title"}</DocumentListHead>
            {!activeCategory && <DocumentListHead className="w-40 truncate">{t("records.table.category") || "Category"}</DocumentListHead>}
            {activeCategory && fields.map(field => <DocumentListHead key={field.id} className="w-44 border-l border-border/60 px-2">
              <button type="button" className="group/column flex w-full items-center gap-1 rounded px-2 py-1.5 text-left uppercase hover:bg-muted"
                title={`Manage property: ${recordFieldLabel(field)}`} onClick={() => onManageProperties(activeCategory, field.id)}>
                <span className="min-w-0 flex-1 truncate">{recordFieldLabel(field)}</span>
                <ChevronDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              </button>
            </DocumentListHead>)}
            <DocumentListHead className="w-60 truncate">{notesProperty.label}</DocumentListHead>
            <DocumentListHead className="w-32 truncate">{t("records.table.status") || "Status"}</DocumentListHead>
            <DocumentListHead className="w-44" align="right">
              <span className="block truncate" title={createdAtLabel}>{createdAtLabel}</span>
            </DocumentListHead>
            {hasPropertiesHeader && <DocumentListHead className="sticky right-0 w-12 border-l border-border/60 bg-card px-2">
              <RecordsTableProperties key={activeCategory?.id ?? currentSite?.id} {...{ activeCategory, categories }}
                onAdd={onAddProperty} onManage={onManageProperties} onViewCategory={onViewCategory} />
            </DocumentListHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groupKeys.map((groupId) => {
            const statusItems = groupedRecords[groupId] || []
            if (statusItems.length === 0) return null
            
            let groupLabel = groupLabels[groupId] ?? groupId
            if (groupBy === "status") {
              groupLabel = recordStatusLabel(groupId, t)
            } else if (groupBy === "category") {
              const cat = categoriesById.get(groupId)
              groupLabel = cat ? cat.name : (t("records.uncategorized") || "Uncategorized")
            } else if (groupBy === "date") {
              if (groupId === "unknown_date") groupLabel = (t("records.unknownDate") || "Unknown Date")
              else {
                const [year, month] = groupId.split("-")
                const d = new Date(parseInt(year), parseInt(month) - 1)
                groupLabel = format(d, "MMMM yyyy")
              }
            } else if (groupBy === "team_member") {
              if (groupId === "unassigned") groupLabel = "Unassigned"
              else groupLabel = resolvedNames[groupId] || "Loading..."
            }

            return (
              <React.Fragment key={groupId}>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={columnCount} className="bg-card py-2.5">
                    <div className="flex items-center gap-2">
                      {groupBy === "status" ? (
                        <StatusDot chip status={groupId} label={groupLabel} />
                      ) : (
                        <span className="text-sm font-medium">{groupLabel}</span>
                      )}
                      <span className="text-[11px] tabular-nums text-muted-foreground/70">
                        {statusItems.length}
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
                {statusItems.map((record) => {
                  const createdDate = record.created_at ? new Date(record.created_at) : null
                  const createdValid = createdDate && !isNaN(createdDate.getTime())
                  const recordCategory = categoriesById.get(record.category_id)
                  const previewCategory = activeCategory ?? recordCategory ?? record.category
                  const categoryLabel = (recordCategory || record.category)?.name || (t("records.uncategorized") || "Uncategorized")

                  return (
                    <TableRow
                      key={record.id}
                      className={cn("group/record border-border/50 hover:bg-secondary/40", selectedRecords.has(record.id) && "bg-primary/5")}
                    >
                      <TableCell className="px-2 py-1">
                        <div className="flex min-w-0 items-center gap-2 pl-2 pr-2">
                          <Checkbox
                            aria-label={`Select ${record.title}`}
                            disabled={record.record_can_edit === false}
                            checked={selectedRecords.has(record.id)}
                            onCheckedChange={() => onToggleRecordSelection(record.id)}
                          />
                          {record.site_id === currentSite?.id && previewCategory?.id === record.category_id && previewCategory.site_id === record.site_id &&
                            <RecordRowGeneratedAvatar fields={previewCategory.template_fields ?? NO_FIELDS} data={record.data} siteId={record.site_id} />}
                          <div className="min-w-0 flex-1">
                            <RecordPropertyCell record={record} property={titleProperty} onSave={onSaveProperty}
                              onOpen={() => onRecordClick(record)} className="font-medium" />
                          </div>
                        </div>
                      </TableCell>
                      {!activeCategory && <TableCell className="px-3 py-1 text-muted-foreground">
                        {recordCategory ? <button type="button" className="flex w-full items-center rounded px-1 text-left hover:underline"
                          title={`View ${categoryLabel} properties`} onClick={() => onViewCategory(recordCategory)}>
                          <span className="min-w-0 flex-1 truncate">{categoryLabel}</span>
                        </button> : <span className="block truncate px-1" title={categoryLabel}>{categoryLabel}</span>}
                      </TableCell>}
                      {fields.map(field => {
                        const ids = field.type === "relation" ? relationValueIds(field, record.relations?.[field.name]) : []
                        const names = ids.map(id => relationLabels[fieldPreviewKey(field, id)])
                        const label = ids.length ? names.map(name => name || "Unavailable link").join(", ") : undefined
                        const member = field.relationTarget === "team_member" && ids.length > 0 && record.site_id === currentSite?.id
                        return <TableCell key={field.id} className="border-l border-border/50 px-2 py-1">
                          <RecordPropertyCell record={record} property={{ key: "field", field, label: recordFieldLabel(field) }}
                            relationLabel={label} onSave={onSaveProperty}>
                            {member ? <span className="inline-flex flex-wrap gap-1">{ids.map((id, index) =>
                              <RecordMemberAvatar key={id} name={names[index]} src={names[index] ? userData[id]?.avatar_url : undefined} />)}</span> : undefined}
                          </RecordPropertyCell>
                        </TableCell>
                      })}
                      <TableCell className="px-2 py-1">
                        <RecordPropertyCell record={record} property={notesProperty} onSave={onSaveProperty} className="text-muted-foreground" />
                      </TableCell>
                      <TableCell className="px-2 py-1">
                        <RecordPropertyCell record={record} property={statusProperty} onSave={onSaveProperty}>
                          <StatusDot chip status={recordStatusGroup(record.status)} label={recordStatusLabel(recordStatusGroup(record.status), t)} />
                        </RecordPropertyCell>
                      </TableCell>
                      <TableCell className="whitespace-nowrap py-1 text-right text-xs tabular-nums text-muted-foreground">
                        {createdValid ? format(createdDate, "MMM d, yyyy") : "—"}
                      </TableCell>
                      {hasPropertiesHeader && <TableCell className="border-l border-border/50 p-0" />}
                    </TableRow>
                  )
                })}
              </React.Fragment>
            )
          })}
        </TableBody>
        {onAddRow && (
          <TableFooter className="bg-card text-muted-foreground">
            <TableRow className="border-t border-border/60 hover:bg-transparent">
              <TableCell colSpan={columnCount} className="px-2 py-1">
                <ToolbarIconButton label={t("addRow")} className="size-8 text-muted-foreground [@media(any-pointer:coarse)]:size-11"
                  disabled={isAddingRow} aria-busy={isAddingRow} onClick={() => onAddRow()}>
                  <Plus className="size-4" aria-hidden />
                </ToolbarIconButton>
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
      {records.length > 0 && <div className="flex items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{Math.min(indexOfFirstItem + 1, totalRecords)}</span>
            {" – "}
            <span className="font-medium text-foreground">{Math.min(indexOfFirstItem + records.length, totalRecords)}</span>
            {" "}
            {t("records.table.of") || "of"}
            {" "}
            <span className="font-medium text-foreground">{totalRecords}</span>
            {" "}
            {t("records.table.records") || "records"}
          </p>
          <Select value={itemsPerPage.toString()} onValueChange={onItemsPerPageChange}>
            <SelectTrigger className="h-8 w-[70px]">
              <SelectValue placeholder={itemsPerPage.toString()} />
            </SelectTrigger>
            <SelectContent side="top">
              {RECORDS_TABLE_PAGE_SIZES.map((value) => (
                <SelectItem key={value} value={value.toString()}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {totalPages > 1 && (
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={onPageChange} />
        )}
      </div>}
    </div>
  )
}
