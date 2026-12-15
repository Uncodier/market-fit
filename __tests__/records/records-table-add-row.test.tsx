import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { RecordsTable } from "@/app/records/components/RecordsTable"
import type { RecordCategory, RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key === "addRow" ? "Add Row" : "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))

const category: RecordCategory = {
  id: "orders", site_id: "site", name: "Orders", description: null, icon: null,
  template_fields: [{ id: "amount", name: "amount", type: "number" }],
  created_at: "2026-06-12T12:00:00Z", updated_at: "2026-06-12T12:00:00Z",
}
const record: RecordItem = {
  id: "record", site_id: category.site_id, category_id: category.id, title: "Order A",
  description: null, status: "draft", data: {}, relations: {},
  created_at: category.created_at, updated_at: category.updated_at,
}

function table(props: Partial<ComponentProps<typeof RecordsTable>> = {}) {
  return <RecordsTable records={[]} categories={[category]} currentPage={1} itemsPerPage={20} totalRecords={0}
    onPageChange={jest.fn()} onItemsPerPageChange={jest.fn()} onRecordClick={jest.fn()} onSaveProperty={jest.fn()}
    onAddProperty={jest.fn()} onManageProperties={jest.fn()} onViewCategory={jest.fn()}
    selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} {...props} />
}

it.each([
  { view: "an empty category", records: [], activeCategory: category },
  { view: "populated All records", records: [record], activeCategory: undefined },
])("adds a row from a full-width table footer in $view", ({ records, activeCategory }) => {
  const onAddRow = jest.fn()
  const onRecordClick = jest.fn()
  render(table({ onAddRow, onRecordClick, records, activeCategory, totalRecords: records.length }))

  const button = screen.getByRole("button", { name: "Add Row" })
  expect(button.closest("tfoot")).not.toBeNull()
  expect(button.closest("td")?.colSpan).toBe(screen.getAllByRole("columnheader").length)
  fireEvent.click(button)
  expect(onAddRow).toHaveBeenCalledTimes(1)
  expect(onAddRow).toHaveBeenCalledWith()
  expect(onRecordClick).not.toHaveBeenCalled()
})

it("prevents repeat activation while pending and allows another attempt once settled", () => {
  const onAddRow = jest.fn()
  const { rerender } = render(table({ onAddRow, isAddingRow: true }))
  const button = screen.getByRole("button", { name: "Add Row" })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute("aria-busy", "true")
  fireEvent.click(button)
  expect(onAddRow).not.toHaveBeenCalled()

  rerender(table({ onAddRow, isAddingRow: false }))
  expect(button).toBeEnabled()
  fireEvent.click(button)
  expect(onAddRow).toHaveBeenCalledTimes(1)
})

it("omits the creation footer when the page does not supply a create action", () => {
  render(table())
  expect(screen.queryByRole("button", { name: "Add Row" })).not.toBeInTheDocument()
  expect(screen.getByRole("table").querySelector("tfoot")).toBeNull()
})