import { fireEvent, render, screen, within } from "@testing-library/react"
import { RecordsTable } from "@/app/records/components/RecordsTable"
import { RecordsKanban } from "@/app/records/components/RecordsKanban"
import type { RecordCategory, RecordItem } from "@/app/records/actions"
import { parsePromptImageInput } from "@/lib/images/prompt-image-contract"

const siteId = "5bc8d080-3698-4fd3-a731-08668f19d843"
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "5bc8d080-3698-4fd3-a731-08668f19d843" } }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))

const field = { id: "f", name: "concept", type: "description", aiPreview: { enabled: true, promptTemplate: "Draw {value} / {value}" } }
const category: RecordCategory = { id: "illustrations", site_id: siteId, name: "Illustrations", description: null, icon: null,
  template_fields: [{ ...field, id: "h", name: "secret", hidden: true }, { ...field, id: "b", name: "blank" }, field, { ...field, id: "s", name: "second" }],
  created_at: "2026-01-01", updated_at: "2026-01-01" }
const row: RecordItem = { id: "row", site_id: siteId, category_id: category.id, category, title: "Sketch", status: "active", description: null,
  data: { concept: "sky & stars $&", second: "unused", blank: "  ", secret: "hidden" }, relations: {}, created_at: category.created_at, updated_at: category.updated_at }
const props = { records: [row], categories: [category], currentPage: 1, itemsPerPage: 20, totalRecords: 1, onPageChange: jest.fn(), onItemsPerPageChange: jest.fn(),
  onRecordClick: jest.fn(), onSaveProperty: jest.fn(), onAddProperty: jest.fn(), onManageProperties: jest.fn(), onViewCategory: jest.fn(),
  selectedRecords: new Set<string>(), onToggleRecordSelection: jest.fn() }

it.each([false, true])("renders one leading avatar from the saved field using the exact Kanban cover URL (category: %s)", filtered => {
  const board = render(<RecordsKanban {...props} sortBy="newest" onUpdateRecordStatus={jest.fn()} kanbanPagination={{}} onLoadMore={jest.fn()} totalCounts={{}} />)
  const cover = screen.getByRole("img", { name: row.title }).getAttribute("src")!
  board.unmount()
  render(<RecordsTable {...props} activeCategory={filtered ? category : undefined} />)
  const edit = screen.getByRole("button", { name: "Edit Title for Sketch" })
  const image = edit.closest("td")!.querySelector("img")!
  expect(image).toHaveAttribute("src", cover)
  expect(image).toHaveAttribute("loading", "lazy")
  expect(image).toHaveAttribute("referrerpolicy", "same-origin")
  expect(image.closest("tr")!.querySelectorAll("img")).toHaveLength(1)
  expect(image.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(parsePromptImageInput(new URL(cover, "https://example.test").searchParams)).toMatchObject({
    site_id: siteId, width: 400, height: 400, prompt: "Draw sky & stars $& / sky & stars $&",
  })
  expect(fetch).not.toHaveBeenCalled()
})

it("does not load from an outdated template, an empty field, or a different workspace", () => {
  const hidden = { ...category, template_fields: category.template_fields.map(f => ({ ...f, hidden: true })) }
  const { container, rerender } = render(<RecordsTable {...props} categories={[hidden]} />)
  expect(container.querySelector("img")).toBeNull()
  rerender(<RecordsTable {...props} records={[{ ...row, data: { secret: "hidden", concept: "  " } }]} />)
  expect(container.querySelector("img")).toBeNull()
  rerender(<RecordsTable {...props} records={[{ ...row, site_id: "other" }]} />)
  expect(container.querySelector("img")).toBeNull()
})

it("keeps the same status chip in the group, cell and editable options", () => {
  render(<RecordsTable {...props} />)
  for (const label of screen.getAllByText("Active")) {
    expect(label.parentElement).toHaveClass("rounded-full")
    expect(label.previousElementSibling).toHaveClass("bg-emerald-500")
  }
  fireEvent.click(screen.getByRole("button", { name: "Edit Status for Sketch" }))
  const active = within(screen.getByRole("option", { name: "Active" })).getByText("Active")
  expect(active.parentElement).toHaveClass("rounded-full")
  expect(active.previousElementSibling).toHaveClass("bg-emerald-500")
})