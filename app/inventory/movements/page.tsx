import { InventoryMovementsPage } from "./components/InventoryMovementsPage"

export default async function Page({ searchParams }: {
  searchParams: Promise<{ demo?: string; sort?: string; itemId?: string | string[] }>
}) {
  const params = await searchParams
  if (params.itemId !== undefined && (typeof params.itemId !== "string" || !params.itemId || params.itemId.length > 64)) {
    return <p role="alert" className="p-6">Invalid catalog item filter.</p>
  }
  return <InventoryMovementsPage demo={params.demo === "1"} itemId={params.itemId} initialSort={params.sort === "oldest" ? "oldest" : "newest"} />
}