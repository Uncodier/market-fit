import Papa from "papaparse"
import { resolveRelationsForSidebar, type RecordCategory, type RecordItem } from "../actions"
import { downloadRecordFile, recordsPdfBlob } from "../[id]/record-output"
import { recordOutputFields } from "../[id]/record-output-document"
import { buildPreviewRequests, fetchPreviewBatches } from "./entity-preview-request"
import { visibleRecordFields } from "./field-visibility"

export interface RecordSelection {
  siteId: string | undefined
  records: RecordItem[]
  categories: RecordCategory[]
  selectedRecords: Set<string>
}

export async function exportSelection({ siteId, records, categories, selectedRecords }: RecordSelection, format: "csv" | "pdf") {
  const selected = records.filter(record => record.site_id === siteId && selectedRecords.has(record.id))
  if (!siteId || !selected.length || selected.length !== selectedRecords.size) {
    throw new Error("Selection has changed. Refresh and select the records again.")
  }
  const byId = new Map(categories.filter(category => category.site_id === siteId).map(category => [category.id, category]))
  const drafts = selected.map(record => {
    const category = byId.get(record.category_id)
    return {
      title: record.title, category: category?.name ?? "", status: record.status,
      description: record.description ?? "", created: record.created_at, updated: record.updated_at,
      fields: visibleRecordFields(category?.template_fields ?? []),
      formData: record.data ?? {}, relationsData: record.relations ?? {},
    }
  })
  const requests = drafts.flatMap(draft => buildPreviewRequests(draft.fields, draft.relationsData))
  const labels = await fetchPreviewBatches(requests, siteId, resolveRelationsForSidebar)
  const rows = drafts.map(draft => ({ ...draft, fields: recordOutputFields(draft, labels) }))
  if (format === "pdf") {
    const blob = await recordsPdfBlob(rows.map(row => ({
      title: row.title, description: row.description, fields: row.fields,
      metadata: [`Category: ${row.category}`, `Status: ${row.status}`, `Created: ${row.created}`, `Updated: ${row.updated}`],
    })))
    return downloadRecordFile(blob, "records.pdf")
  }

  const columns = [...new Set(rows.flatMap(row => row.fields.map(field => field.label)))]
  const csv = Papa.unparse([
    ["Title", "Category", "Status", "Description", "Created At", "Updated At", ...columns],
    ...rows.map(row => {
      const values = new Map<string, string>()
      for (const { label, value } of row.fields) {
        values.set(label, values.has(label) ? `${values.get(label)}\n${value}` : value)
      }
      return [row.title, row.category, row.status, row.description, row.created, row.updated,
        ...columns.map(label => values.get(label) ?? "")]
    }),
  ], { escapeFormulae: /^[\s]*[=+@-]|^[\t\r\n]/ })
  downloadRecordFile(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }), "records.csv")
}