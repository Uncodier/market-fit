import { useState } from "react"
import { createRoot } from "react-dom/client"
import { SortableRecordCategories } from "../../app/records/components/SortableRecordCategories"
import type { SaveSidebarOrder } from "../../app/records/lib/sidebar-category-order"

function category(id: string, parent: string | null, position: number) {
  return {
    id, name: id, site_id: "offline-site", parent_category_id: parent, sidebar_position: position,
    description: null, icon: null, template_fields: [], created_at: "2026-01-01", updated_at: "2026-01-01",
  }
}

function Fixture() {
  const [rows, setRows] = useState([
    category("Accounts", null, 0), category("Customers", "Accounts", 0), category("Vendors", "Accounts", 1),
    category("Projects", null, 1), category("Plans", "Projects", 0), category("Reviews", "Projects", 1),
  ])
  const [saves, setSaves] = useState<Parameters<SaveSidebarOrder>[]>([])
  const [selected, select] = useState<string>()
  const save: SaveSidebarOrder = async (...args) => {
    setSaves(prev => [...prev, args])
    const ordered = args[3]
    setRows(prev => prev.map(row => ordered.includes(row.id) ? { ...row, sidebar_position: ordered.indexOf(row.id) } : row))
    return {}
  }

  return <>
    <nav data-selected={selected}>
      <SortableRecordCategories categories={rows} onReorder={save}>
        {(row, dragProps) => <button type="button" {...dragProps} onClick={() => select(row.id)}>{row.name}</button>}
      </SortableRecordCategories>
    </nav>
    <output hidden>{JSON.stringify(saves)}</output>
  </>
}

createRoot(document.querySelector("main")!).render(<Fixture />)