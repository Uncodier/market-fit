import type { ExpenseFormDims } from "./ExpenseAttributionFields"
import type { RelationSelectValue } from "@/app/components/ui/relation-select"
import type { ExpenseRow } from "./ExpensesTable"

type RelationId = "campaignId" | "campaign_id" | "locationId" | "location_id" | "leadId" | "lead_id" |
  "catalogItemId" | "catalog_item_id" | "catalogCategoryId" | "catalog_category_id"
export type EditableExpense = Partial<ExpenseRow> & Partial<Record<RelationId, string | null>> & {
  accountingState?: string; payable?: unknown
}

function existing(id?: string | null): RelationSelectValue {
  return id ? { mode: "existing", id, label: "" } : null
}

export function initialExpenseForm(expense: EditableExpense | null | undefined, currency: string) {
  return {
    amount: expense?.amount != null ? String(expense.amount) : "",
    currency: expense?.currency || currency,
    type: expense?.type || "fixed", category: expense?.category || "content",
    date: expense?.date || new Date().toISOString().slice(0, 10), notes: expense?.description || "",
    campaignValue: existing(expense?.campaignId || expense?.campaign_id),
    locationValue: existing(expense?.locationId || expense?.location_id),
    leadValue: existing(expense?.leadId || expense?.lead_id),
    catalogItemValue: existing(expense?.catalogItemId || expense?.catalog_item_id),
    catalogCategoryValue: existing(expense?.catalogCategoryId || expense?.catalog_category_id),
  }
}

export function displayExpenseRelations(dims: ExpenseFormDims, campaigns: { id: string; title: string }[],
  locations: { id: string; name: string }[], items: { id: string; name: string }[],
  categories: { id: string; name: string }[], leads: { id: string; name?: string | null }[]) {
  function named(value: RelationSelectValue, options: { id: string; name?: string | null; title?: string }[]) {
    if (value?.mode !== "existing" || value.label) return value
    const match = options.find(option => option.id === value.id)
    return { ...value, label: match?.name || match?.title || value.id }
  }
  return { ...dims, campaignValue: named(dims.campaignValue, campaigns), locationValue: named(dims.locationValue, locations),
    catalogItemValue: named(dims.catalogItemValue, items), catalogCategoryValue: named(dims.catalogCategoryValue, categories),
    leadValue: named(dims.leadValue, leads) }
}