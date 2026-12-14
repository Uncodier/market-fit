import type { RecordCategory } from "../actions"
import { manyLinksUnavailable } from "../lib/many-link-capability"
import { RecordMemberLinkNotice } from "./RecordMemberLinkNotice"
import { MAX_RELATION_IDS, type RelationCardinality } from "../lib/relation-values"

export type RelationSettings = {
  relationTarget?: string
  targetCategoryId?: string
  relationCardinality?: RelationCardinality
}

export const newRelationSettings = { relationTarget: "record_category", relationCardinality: "one" } as const

const targets = {
  record_category: "Record categories", record: "Records in a category",
  lead: "Lead", company: "Company", supplier: "Supplier", sales_order: "Sales order", deal: "Deal",
  campaign: "Campaign", catalog_item: "Catalog item", content: "Content", task: "Task", sale: "Sale",
  purchase: "Purchase", quotation: "Quotation",
}

const selectClass = "h-9 w-full rounded-md border bg-background px-2 text-sm"

export function RecordRelationSettings({ value, categories, manyReady, onChange }: {
  manyReady: boolean | null
  value: RelationSettings
  categories: Pick<RecordCategory, "id" | "name">[]
  onChange: (updates: Partial<RelationSettings>) => void
}) {
  // Before relation targets were explicit, an omitted target meant Lead.
  const target = value.relationTarget ?? "lead"
  return <div className="space-y-3">
    {target !== "team_member" && <label className="block space-y-1 text-sm font-medium">
      <span>Relation target</span>
      <select className={selectClass} value={target} onChange={event => onChange({ relationTarget: event.target.value, targetCategoryId: undefined })}>
        {Object.entries(targets).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        {target === "person" && <option value="person" disabled>Contact / Person (Legacy)</option>}
      </select>
    </label>}
    {target === "record" && <label className="block space-y-1 text-sm font-medium">
      <span>Target Record Category</span>
      <select className={selectClass} value={value.targetCategoryId ?? "any"}
        onChange={event => onChange({ targetCategoryId: event.target.value === "any" ? undefined : event.target.value })}>
        <option value="any">Any category</option>
        {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        {value.targetCategoryId && !categories.some(({ id }) => id === value.targetCategoryId) &&
          <option value={value.targetCategoryId} disabled>Unavailable category</option>}
      </select>
    </label>}
    {target !== "person" && <label className="block space-y-1 text-sm font-medium">
      <span>How many links per record?</span>
      <select className={selectClass} value={value.relationCardinality ?? "one"}
        onChange={event => {
          if (event.target.value === "one" || (event.target.value === "many" && manyReady)) {
            onChange({ relationCardinality: event.target.value })
          }
        }}>
        <option value="one">One link</option>
        <option value="many" disabled={!manyReady}>Multiple links (up to {MAX_RELATION_IDS})</option>
      </select>
    </label>}
    {target !== "person" && !manyReady && <p role="status" className="text-xs text-muted-foreground">
      {manyReady === null ? "Checking whether multiple links are available…" : manyLinksUnavailable}
    </p>}
    {target === "team_member" && <RecordMemberLinkNotice many={value.relationCardinality === "many"} />}
  </div>
}