import { fireEvent, render, screen } from "@testing-library/react"
import { RecordsSidebar } from "@/app/records/components/RecordsSidebar"
import { groupSidebarCategories, isValidSidebarParent } from "@/app/records/lib/sidebar-category-order"
import type { RecordCategory } from "@/app/records/actions"

jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))

function category(id: string, parent: string | null = null, position: number | null = null): RecordCategory {
  return { id, site_id: "site", parent_category_id: parent, name: id, sidebar_position: position, created_at: "2026-12-16T01:00:00+00:00",
    updated_at: "2026-12-16T01:00:00+00:00", template_fields: [], icon: null, description: null }
}

it("sorts siblings independently and preserves full timestamp precision for unpositioned categories", () => {
  const root = category("root", null, 3)
  const exact = category("z")
  const micros = { ...category("aa"), created_at: "2026-12-16T01:00:00.000003+00:00" }
  const undated = category("undated")
  Object.assign(undated, { created_at: null }) // Legacy database row.
  const raw = [micros, category("a", "root", 1), exact, root, undated, category("b", "root", 0)]
  const groups = groupSidebarCategories(raw)
  expect(groups.get(null)?.map(c => c.id)).toEqual(["root", "z", "aa", "undated"])
  expect(groups.get("root")?.map(c => c.id)).toEqual(["b", "a"])
  expect(raw[0]).toBe(micros)
})

const props = { records: [], selectedCategory: "all", selectedRelation: null, onSelectCategory: jest.fn(), onEditTemplate: jest.fn(),
  isCollapsed: false, onReorder: jest.fn(), onOpenTrash: jest.fn() }

it("offers only reachable same-site parents outside the moved subtree", () => {
  const rows = [category("root"), category("source", "root"), category("child", "source"), category("grandchild", "child"),
    category("valid", "root"), category("cycle", "loop"), category("loop", "cycle"), category("orphan", "missing"),
    { ...category("foreign"), site_id: "other" }]
  const map = new Map(rows.map(c => [c.id, c]))
  expect(rows.filter(c => isValidSidebarParent(map, rows[1], c)).map(c => c.id)).toEqual(["root", "valid"])
})

it("uses the existing row button, leaving selection, edit, All Records and Trash independent", () => {
  const categories = [category("Second", null, 1), category("First", null, 0), category("Child", "First"), category("Another", "First")]
  const { container } = render(<RecordsSidebar categories={categories} {...props} />)
  const attr = "data-rfd-drag-handle-draggable-id"
  const row = screen.getByRole("button", { name: "First" })
  expect(row).toHaveAttribute(attr, "First")
  expect(Array.from(container.querySelectorAll(`[${attr}]`)).map(el => el.textContent)).toEqual(["First", "Another", "Child", "Second"])
  const settings = screen.getByRole("button", { name: "Edit template: First" })
  for (const button of [settings, screen.getByRole("button", { name: "All Records" }), screen.getByRole("button", { name: "Trash" })]) {
    expect(button.closest(`[${attr}]`)).toBeNull()
  }
  fireEvent.click(settings)
  expect(props.onEditTemplate).toHaveBeenCalledWith(categories[1])
  fireEvent.click(row)
  expect(props.onSelectCategory).toHaveBeenCalledWith("First", null)
  expect(props.onReorder).not.toHaveBeenCalled()
})

it("disables reordering without edit capability or before the sidebar migration", () => {
  const categories = [category("one"), category("two")]
  const view = render(<RecordsSidebar {...props} categories={categories} onReorder={undefined} />)
  expect(view.container.querySelector("[data-rfd-draggable-id]")).toBeNull()
  view.rerender(<RecordsSidebar {...props} categories={categories.map(c => ({ ...c, sidebar_position: undefined }))} />)
  expect(view.container.querySelector("[data-rfd-draggable-id]")).toBeNull()
})

it("collapses and expands only the requested category's children, independently of selection", () => {
  const select = jest.fn()
  render(<RecordsSidebar {...props} onSelectCategory={select} categories={[
    category("Accounts"), category("Orders"), category("Vendors", "Accounts"), category("Pending", "Orders"),
  ]} />)
  const toggle = screen.getByRole("button", { name: "Toggle subcategories for Accounts", expanded: true })
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute("aria-expanded", "false")
  expect(screen.queryByRole("button", { name: "Vendors" })).toBeNull()
  expect(screen.getByRole("button", { name: "Pending" })).toBeVisible()
  expect(select).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Accounts" }))
  expect(toggle).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByRole("button", { name: "Vendors" })).toBeVisible()
  expect(select).toHaveBeenCalledWith("Accounts", null)
})