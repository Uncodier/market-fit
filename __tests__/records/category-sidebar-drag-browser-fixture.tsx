import { useState } from "react"
import { createRoot } from "react-dom/client"
import { SortableRecordCategories } from "../../app/records/components/SortableRecordCategories"
import type { SaveSidebarOrder, SaveSidebarParent } from "../../app/records/lib/sidebar-category-order"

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
  const [moves, setMoves] = useState<string[][]>([])
  const [nesting, setNesting] = useState(false)
  const [selected, select] = useState<string>()
  const save: SaveSidebarOrder = async (...args) => {
    setSaves(prev => [...prev, args])
    const ordered = args[3]
    setRows(prev => prev.map(row => ordered.includes(row.id) ? { ...row, sidebar_position: ordered.indexOf(row.id) } : row))
    return {}
  }

  const move: SaveSidebarParent = async (category, parent) => {
    setMoves(current => [...current, [category.id, parent.id]])
    setRows(current => current.map(row => row.id === category.id ? { ...row, parent_category_id: parent.id,
      sidebar_position: current.filter(r => r.parent_category_id === parent.id).length } : row))
    return {}
  }
  return <>
    <button type="button" onClick={() => setNesting(true)}>Enable nesting</button>
    <nav data-selected={selected}>
      <SortableRecordCategories categories={rows} onReorder={save} onReparent={nesting ? move : undefined}>
        {(row, dragProps, branch) => <><div data-category-row={row.id} data-parent={row.parent_category_id ?? "root"}>
          <button type="button" {...dragProps} onClick={() => select(row.id)}>{row.name}</button>
          {nesting && branch.hasChildren && <button type="button" aria-label={`Toggle ${row.name}`} aria-expanded={branch.expanded}
            onClick={() => branch.setExpanded(!branch.expanded)}>▸</button>}
        </div><div data-category-drop-outlet={row.id} /></>}
      </SortableRecordCategories>
    </nav>
    <output id="orders" hidden>{JSON.stringify(saves)}</output>
    <output id="moves" hidden>{JSON.stringify(moves)}</output>
  </>
}

createRoot(document.querySelector("main")!).render(<Fixture />)