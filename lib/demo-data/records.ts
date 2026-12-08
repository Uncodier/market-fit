import { habituallRecords } from "./habituall/records"
import { saasRecords } from "./saas/records"
import { ecomRecords } from "./ecom/records"

const workspaces = new Map([
  ["demo-habituall", habituallRecords],
  ["demo-saas-en-123", saasRecords],
  ["demo-ecom-es-456", ecomRecords],
])

export const demoRecordsReadOnly = "Demo records are read-only."

export function getDemoRecords(siteId: string) {
  const workspace = workspaces.get(siteId)
  if (!workspace) throw new Error("Unknown demo workspace")
  const categories = workspace.record_categories
  const records = workspace.records.map(record => ({
    ...record, category: categories.find(category => category.id === record.category_id),
  }))
  return { categories, records }
}