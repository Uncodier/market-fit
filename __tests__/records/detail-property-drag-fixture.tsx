import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { SortablePropertyRows } from "../../app/records/[id]/components/SortablePropertyRows"
import type { MoveCategoryProperty } from "../../app/records/lib/category-property-change"

const fields = [{ id: "a", name: "Amount" }, { id: "b", name: "Date" }, { id: "c", name: "Location" }]

function Fixture() {
  const [rows, setRows] = useState(fields)
  const [saves, setSaves] = useState<MoveCategoryProperty[]>([])
  const [stale, setStale] = useState(false)
  useEffect(() => {
    const refresh = () => setRows(current => [...current].reverse())
    window.addEventListener("fixture:refresh", refresh)
    return () => window.removeEventListener("fixture:refresh", refresh)
  }, [])
  function move(change: MoveCategoryProperty) {
    setSaves(prev => [...prev, change])
    const next = rows.filter(f => f.id !== change.fieldId)
    next.splice(next.findIndex(f => f.id === change.targetId) + Number(change.placement === "after"), 0,
      rows.find(f => f.id === change.fieldId)!)
    setRows(next)
  }
  return <>
    <h1>Example record</h1>
    <SortablePropertyRows fields={rows} disabled={false} onMove={move} onStaleOrder={() => setStale(true)}
      rowClassName={() => "grid grid-cols-2 h-12"} renderLabel={field => <span>{field.name}</span>}
      renderValue={field => <input aria-label={`${field.name} value`} defaultValue={field.name} />} />
    <p>Record notes</p><output data-saves={JSON.stringify(saves)} data-stale={stale} />
  </>
}

createRoot(document.querySelector("main")!).render(<Fixture />)