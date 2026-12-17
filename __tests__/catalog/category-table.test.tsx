import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { updateCatalogAvailability } from "@/app/catalog/actions"
import { CatalogTable } from "@/app/catalog/components/CatalogTable"
import type { CatalogCategory } from "@/app/types"
import { KanbanView } from "@/app/catalog/components/KanbanView"
import { marketplaceItem } from "../marketplace/catalog-fixture"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({
  t: (key: string) => key === "catalog.search.relatedResults" ? "Related results" : "",
}) }))
jest.mock("@/app/catalog/actions", () => ({ updateCatalogAvailability: jest.fn() }))
jest.mock("@/app/catalog/components/EditCatalogCategoryDialog", () => ({
  EditCatalogCategoryDialog: ({ category, open }: { category: CatalogCategory | null; open: boolean }) =>
    open ? <div role="dialog">{category?.name}</div> : null,
}))

const category: CatalogCategory = {
  id: "category", site_id: "site", name: "Empty category", status: "active",
  sort_order: 0, created_at: "2026-10-12", updated_at: "2026-10-12",
}

it.each(["active", "archived"] as const)("keeps an empty %s category editable", (status) => {
  render(<CatalogTable items={[]} categories={[{ ...category, status }]} onUpdate={jest.fn()} />)
  expect(screen.getByText("Empty category")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Edit category" }))
  expect(screen.getByRole("dialog")).toHaveTextContent("Empty category")
})

it("preserves the empty state when no items or categories exist", () => {
  render(<CatalogTable items={[]} categories={[]} onUpdate={jest.fn()} />)
  expect(screen.getByText("No items found")).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit category" })).not.toBeInTheDocument()
})

it('shows an unconfirmed variant update instead of a success toast and refreshes without resaving', async () => {
  const message = 'Parent saved. Variant updates were not confirmed. Refresh the catalog.'
  jest.mocked(updateCatalogAvailability).mockResolvedValueOnce({ parentSaved: true, error: message })
  const failure = jest.spyOn(toast, 'error'), success = jest.spyOn(toast, 'success')
  const refresh = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    render(<CatalogTable items={[{ ...marketplaceItem('item'), site_id: 'site', availability_mode: 'manual' }]} categories={[]} onUpdate={refresh} />)
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Unavailable' }), { key: 'Enter' })
    await waitFor(() => expect(failure).toHaveBeenCalledWith(message, { id: expect.anything() }))
    expect(success).not.toHaveBeenCalled()
    expect(refresh.mock.calls).toEqual([[]])
    expect(jest.mocked(updateCatalogAvailability).mock.calls).toEqual([['site', 'item', { availability_status: 'unavailable' }]])
  } finally {
    HTMLElement.prototype.scrollIntoView = original
    failure.mockRestore(); success.mockRestore()
  }
})

it.each([CatalogTable, KanbanView])("preserves relevance across categories and variants in search", Component => {
  const ranked = [
    { ...marketplaceItem("best"), name: "Best match", parent_id: "parent" },
    { ...marketplaceItem("second"), name: "Second match", category_id: category.id },
    { ...marketplaceItem("third"), name: "Third match" },
  ]
  const { container } = render(<Component items={ranked} categories={[category]} searchQuery="query" onUpdate={jest.fn()} />)
  expect(screen.getByText("Search results · relevance")).toBeInTheDocument()
  expect(screen.queryByText("Empty category")).not.toBeInTheDocument()
  const text = container.textContent || ""
  expect(text.indexOf("Best match")).toBeLessThan(text.indexOf("Second match"))
  expect(text.indexOf("Second match")).toBeLessThan(text.indexOf("Third match"))
})

it.each([CatalogTable, KanbanView])("labels related Catalog sections without claiming exact matches", Component => {
  const items = [marketplaceItem("related")]
  const view = render(<Component items={items} categories={[category]} searchQuery="query" resultKind="related" onUpdate={jest.fn()} />)
  expect(screen.getByText("Related results")).toBeInTheDocument()
  expect(screen.queryByText("Search results · relevance")).not.toBeInTheDocument()
  view.rerender(<Component items={[]} categories={[category]} searchQuery="query" resultKind="related" onUpdate={jest.fn()} />)
  expect(screen.queryByText("Related results")).not.toBeInTheDocument()
})