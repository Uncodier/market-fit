/** @jest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RECORDS_TABLE_PAGE_SIZES, RecordsTable } from "@/app/records/components/RecordsTable"
import { RecordsCalendarViews } from "@/app/records/components/records-calendar-views"
import { recordPropertyUpdate } from "@/app/records/lib/record-properties"
import { RecordPropertyCell } from "@/app/records/components/RecordPropertyEditor"
import { getManyLinkCapability, resolveRelationsForSidebar, type RecordCategory, type RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn(), getManyLinkCapability: jest.fn(async () => true) }))
jest.mock("@/app/records/hooks/useRelationOptions", () => ({
  useRelationOptions: () => ({
    relationOptions: { team_member: [{ id: "replacement-id", label: "Jordan" }] },
    relationErrors: {}, handleSearchChange: jest.fn(),
  }),
}))

const category: RecordCategory = {
  id: "category", site_id: "site", name: "Orders", description: null, icon: null,
  created_at: "2026-06-12T12:00:00Z", updated_at: "2026-06-12T12:00:00Z",
  template_fields: [
    { id: "amount", name: "amount", label: "Amount", type: "number" },
    { id: "paid", name: "paid", label: "Paid", type: "boolean" },
    { id: "owner", name: "owner", label: "Owner", type: "relation", relationTarget: "team_member" },
    { id: "priority", name: "priority", label: "Priority", type: "select", options: ["Low", "High"], optionColors: [{ value: "High", color: "#123456" }] },
  ],
}
const record: RecordItem = {
  id: "record", site_id: "site", category_id: category.id, category,
  title: "Order A", description: "Old description", status: "draft",
  data: { amount: 0, paid: false }, relations: { owner: "owner-id", historical: "other-id" },
  created_at: category.created_at, updated_at: category.updated_at,
}

function renderTable(activeCategory?: RecordCategory, onSave = jest.fn().mockResolvedValue({}), records = [record], categories = [category]) {
  const onOpen = jest.fn()
  const onAdd = jest.fn().mockResolvedValue({})
  const onManage = jest.fn()
  const onView = jest.fn()
  render(<RecordsTable records={records} categories={categories} activeCategory={activeCategory}
    currentPage={1} itemsPerPage={RECORDS_TABLE_PAGE_SIZES[0]} totalRecords={records.length} onPageChange={jest.fn()} onItemsPerPageChange={jest.fn()}
    selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} onRecordClick={onOpen} onSaveProperty={onSave}
    onAddProperty={onAdd} onManageProperties={onManage} onViewCategory={onView} />)
  return { onOpen, onSave, onAdd, onManage, onView }
}

const originalObserver = globalThis.ResizeObserver
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
afterAll(() => { globalThis.ResizeObserver = originalObserver })

beforeEach(() => {
  jest.mocked(resolveRelationsForSidebar).mockResolvedValue({ "team_member:owner-id": "Alex" })
})

it("opens a shared document without inline editing or bulk selection", async () => {
  const shared = { ...record, record_can_edit: false }
  const { onOpen, onSave } = renderTable(category, undefined, [shared])
  expect(screen.getByRole("checkbox", { name: "Select Order A" })).toBeDisabled()
  expect(screen.getByRole("checkbox", { name: "Paid for Order A" })).toBeDisabled()
  expect(screen.queryByRole("button", { name: "Edit Title for Order A" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Open record: Order A" }))
  expect(onOpen).toHaveBeenCalledWith(shared)
  expect(onSave).not.toHaveBeenCalled()
  await screen.findByRole("img", { name: "Alex" })
})

it("shows category fields in order, renders member avatars, and edits a cell without opening the record", async () => {
  const { onOpen, onSave } = renderTable(category)
  expect(screen.getByRole("table").closest(".bg-card")).not.toBeNull()
  expect(screen.getByRole("columnheader", { name: "Title" }).closest("thead")).toHaveClass("bg-card")
  expect(screen.getAllByRole("columnheader").map(header => header.textContent)).toEqual([
    "Title", "Amount", "Paid", "Owner", "Priority", "Notes", "Status", "Created At", "",
  ])
  expect(screen.getByText("0")).toBeInTheDocument()
  expect(screen.getByRole("checkbox", { name: "Paid for Order A" })).not.toBeChecked()
  const avatar = await screen.findByRole("img", { name: "Alex" })
  expect(avatar).toHaveTextContent("A")
  expect(avatar.closest("button")).toHaveAttribute("title", "Alex")
  expect(screen.queryByText("Alex")).not.toBeInTheDocument()
  act(() => screen.getByRole("button", { name: "Edit Amount for Order A" }).focus())
  const input = screen.getByRole("spinbutton", { name: "Amount" })
  expect(input).toHaveFocus()
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: "42.5" } })
  fireEvent.keyDown(input, { key: "Enter" })
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument())
  expect(onSave).toHaveBeenCalledWith(record, { data: { amount: 42.5, paid: false } })
  expect(onOpen).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Open record: Order A" }))
  expect(onOpen).toHaveBeenCalledWith(record)
})

it("does not render a hidden property even when the category editor retains its definition", async () => {
  const hiddenCategory = { ...category, template_fields: category.template_fields.map(field => field.id === "paid"
    ? { ...field, hidden: true } : field) }
  renderTable(hiddenCategory, undefined, [{ ...record, category: hiddenCategory }], [hiddenCategory])
  expect(screen.queryByRole("columnheader", { name: "Paid" })).not.toBeInTheDocument()
  expect(screen.queryByRole("checkbox", { name: "Paid for Order A" })).not.toBeInTheDocument()
  expect(screen.getByRole("columnheader", { name: "Amount" })).toBeVisible()
  expect(await screen.findByRole("img", { name: "Alex" })).toBeVisible()
})

it("keeps inline editing and category navigation in All records without row property buttons", async () => {
  const { onOpen, onSave, onView } = renderTable(undefined, jest.fn().mockResolvedValue({ error: "Record changed", conflict: true }))
  expect(screen.getByRole("columnheader", { name: "Category" })).toBeInTheDocument()
  expect(screen.queryByRole("columnheader", { name: "Paid" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Edit properties for Order A" })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Orders" }))
  expect(onView).toHaveBeenCalledWith(category)
  fireEvent.click(screen.getByRole("button", { name: "Edit Status for Order A" }))
  expect(screen.getByRole("option", { name: "Active" })).toBeInTheDocument()
  fireEvent.click(screen.getByRole("option", { name: "Published" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Record changed")
  expect(screen.queryByRole("combobox", { name: "Status" })).not.toBeInTheDocument()
  expect(onSave).toHaveBeenCalledWith(record, { status: "published" })
  expect(onOpen).not.toHaveBeenCalled()
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it.each([true, false])("truncates long category labels without shortening their text (navigable: %s)", navigable => {
  const longCategory = { ...category, name: "Quarterly Reports for International Investors" }
  const { onView } = renderTable(undefined, undefined, [{ ...record, category: longCategory }], navigable ? [longCategory] : [])
  const label = screen.getByText(longCategory.name)
  expect(label).toHaveClass("truncate")
  if (navigable) {
    const button = screen.getByRole("button", { name: longCategory.name })
    expect(button).toHaveClass("w-full")
    expect(button).toHaveAttribute("title", `View ${longCategory.name} properties`)
    fireEvent.click(button)
    expect(onView).toHaveBeenCalledWith(longCategory)
  } else {
    expect(label).toHaveAttribute("title", longCategory.name)
    expect(label.closest("button")).toBeNull()
  }
})

it("discards an inline draft with Escape without reopening the editor or saving", () => {
  const { onSave } = renderTable()
  act(() => screen.getByRole("button", { name: "Edit Title for Order A" }).focus())
  const input = screen.getByRole("textbox", { name: "Title" })
  fireEvent.change(input, { target: { value: "Abandoned draft" } })
  fireEvent.keyDown(input, { key: "Escape" })
  expect(screen.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Edit Title for Order A" })).toHaveFocus()
  expect(onSave).not.toHaveBeenCalled()
})

it.each([undefined, category])("puts notes in their own editable cell", async activeCategory => {
  const { onSave } = renderTable(activeCategory)
  const title = screen.getByRole("button", { name: "Edit Title for Order A" })
  const notes = screen.getByRole("button", { name: "Edit Notes for Order A" })
  expect(screen.getByRole("columnheader", { name: "Notes" })).toBeInTheDocument()
  expect(title.closest("td")).not.toBe(notes.closest("td"))
  expect(notes).toHaveTextContent("Old description")
  act(() => notes.focus())
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "First line\nSecond line" } })
  act(() => screen.getByRole("button", { name: "Open record: Order A" }).focus())
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(record, { description: "First line\nSecond line" }))
  if (activeCategory) await screen.findByRole("img", { name: "Alex" })
})

it("opens the relation menu on focus and saves as soon as an option is picked", async () => {
  const { onSave } = renderTable(category)
  await screen.findByRole("img", { name: "Alex" })
  act(() => screen.getByRole("button", { name: "Edit Owner for Order A" }).focus())
  const input = screen.getByRole("combobox", { name: "Owner" })
  expect(input).toHaveFocus()
  const option = await screen.findByRole("option", { name: "Jordan" })
  expect(fireEvent.mouseDown(option)).toBe(false)
  fireEvent.click(option)
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(record, { relations: { owner: "replacement-id", historical: "other-id" } }))
  expect(screen.queryByRole("listbox", { name: "Owner" })).not.toBeInTheDocument()
})

const ownersProperty = { key: "field", label: "Owners", field: { id: "owners", name: "owners", type: "relation", relationTarget: "team_member", relationCardinality: "many" } } as const

it("edits several links inline and saves the array on blur without dropping other relations", async () => {
  const onSave = jest.fn().mockResolvedValue({})
  const item = { ...record, relations: { ...record.relations, owners: ["retained", "removed"] } }
  render(<><RecordPropertyCell property={ownersProperty} record={item} onSave={onSave} /><button>Outside cell</button></>)
  const cell = screen.getByRole("button", { name: "Edit Owners for Order A" })
  expect(cell).toHaveTextContent("2 linked records")
  act(() => cell.focus())
  const input = screen.getByRole("combobox", { name: "Owners" })
  expect(input).toHaveFocus()
  const option = await screen.findByRole("option", { name: "Jordan" })
  expect(fireEvent.mouseDown(option)).toBe(false)
  fireEvent.click(option)
  fireEvent.click(screen.getByRole("button", { name: "Remove removed from Owners" }))
  expect(onSave).not.toHaveBeenCalled()
  act(() => screen.getByRole("button", { name: "Outside cell" }).focus())
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(item, { relations: { ...record.relations, owners: ["retained", "replacement-id"] } }))
  expect(onSave).toHaveBeenCalledTimes(1)
})

it.each(["Escape", "undo"])("does not save a discarded or reverted many-link draft (%s)", async action => {
  const onSave = jest.fn().mockResolvedValue({})
  const item = { ...record, relations: { ...record.relations, owners: [] } }
  render(<><RecordPropertyCell property={ownersProperty} record={item} onSave={onSave} /><button>Outside cell</button></>)
  const name = "Edit Owners for Order A"
  act(() => screen.getByRole("button", { name }).focus())
  const option = await screen.findByRole("option", { name: "Jordan" })
  fireEvent.click(option)
  if (action === "Escape") fireEvent.keyDown(screen.getByRole("combobox", { name: "Owners" }), { key: "Escape" })
  else {
    fireEvent.click(screen.getByRole("button", { name: "Remove Jordan from Owners" }))
    act(() => screen.getByRole("button", { name: "Outside cell" }).focus())
  }
  expect(screen.getByRole("button", { name })).toHaveTextContent("Empty")
  expect(onSave).not.toHaveBeenCalled()
})

it("lets the user choose a select option with the keyboard and saves immediately", async () => {
  const { onSave } = renderTable(category)
  await screen.findByRole("img", { name: "Alex" })
  act(() => screen.getByRole("button", { name: "Edit Priority for Order A" }).focus())
  const input = screen.getByRole("combobox", { name: "Priority" })
  expect(screen.getByRole("listbox", { name: "Priority" })).toBeInTheDocument()
  expect(within(screen.getByRole("option", { name: "High" })).getByText("High")).toHaveClass("rounded-full")
  expect(within(screen.getByRole("option", { name: "High" })).getByText("High")).toHaveStyle({ backgroundColor: "#123456", color: "#ffffff" })
  fireEvent.keyDown(input, { key: "ArrowDown" })
  fireEvent.keyDown(input, { key: "ArrowDown" })
  fireEvent.keyDown(input, { key: "Enter" })
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(record, { data: { amount: 0, paid: false, priority: "High" } }))
  expect(screen.queryByRole("listbox", { name: "Priority" })).not.toBeInTheDocument()
})

it("uses the saved template's new order for headers and cells even when the row has the old template", async () => {
  const reordered = { ...category, template_fields: [...category.template_fields].reverse() }
  renderTable(reordered)
  expect(screen.getAllByRole("columnheader").map(header => header.textContent)).toEqual([
    "Title", "Priority", "Owner", "Paid", "Amount", "Notes", "Status", "Created At", "",
  ])
  const row = screen.getByRole("button", { name: "Edit Title for Order A" }).closest("tr")!
  expect(within(row).getAllByRole("cell").slice(1, 5).map(cell => (within(cell).queryByRole("checkbox") ?? within(cell).getByRole("button")).getAttribute("aria-label")))
    .toEqual(["Edit Priority for Order A", "Edit Owner for Order A", "Paid for Order A", "Edit Amount for Order A"])
  await screen.findByRole("img", { name: "Alex" })
})

it("adds a typed property from the header of an empty category", async () => {
  const { onAdd, onManage, onView } = renderTable(category, undefined, [])
  fireEvent.click(screen.getByRole("button", { name: "Amount" }))
  expect(onManage).toHaveBeenCalledWith(category, "amount")
  const trigger = screen.getByRole("button", { name: "Add property" })
  expect(trigger.closest("th")).not.toBeNull()
  expect(trigger.textContent).toBe("")
  fireEvent.click(trigger)
  const dialog = within(screen.getByRole("dialog", { name: "Add property" }))
  fireEvent.change(dialog.getByLabelText("Property name"), { target: { value: "Stage" } })
  fireEvent.change(dialog.getByLabelText("Property type"), { target: { value: "select" } })
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  expect(dialog.getByRole("alert")).toHaveTextContent("Add at least one select option")
  expect(onAdd).not.toHaveBeenCalled()
  const addOption = dialog.getByRole("button", { name: "Add Option" })
  fireEvent.click(addOption)
  const first = dialog.getByRole("textbox", { name: "Option 1" })
  expect(first).toHaveFocus()
  fireEvent.change(first, { target: { value: "Needs review, urgent" } })
  fireEvent.click(addOption)
  const second = dialog.getByRole("textbox", { name: "Option 2" })
  expect(second).toHaveFocus()
  fireEvent.change(second, { target: { value: "  " } })
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  expect(dialog.getByRole("alert")).toHaveTextContent("Option 2 must not be blank")
  fireEvent.change(second, { target: { value: "Needs review, urgent" } })
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  expect(dialog.getByRole("alert")).toHaveTextContent("Option 2 is a duplicate")
  expect(onAdd).not.toHaveBeenCalled()
  fireEvent.change(second, { target: { value: " Ready " } })
  const firstColor = (dialog.getByLabelText("Color for option 1") as HTMLInputElement).value
  fireEvent.change(dialog.getByLabelText("Color for option 2"), { target: { value: "#facade" } })
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining({ label: "Stage", type: "select", options: ["Needs review, urgent", " Ready "],
    optionColors: [{ value: "Needs review, urgent", color: firstColor }, { value: " Ready ", color: "#facade" }] }))
  expect(onView).not.toHaveBeenCalled()
})

it("uses the selected category for a property added from All records", async () => {
  const { onAdd, onView } = renderTable()
  fireEvent.click(screen.getByRole("button", { name: "Add property" }))
  expect(screen.queryByLabelText("Property name")).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: category.id } })
  fireEvent.change(screen.getByLabelText("Property name"), { target: { value: "Reference" } })
  fireEvent.click(screen.getByRole("button", { name: /^Add$/ }))
  await waitFor(() => expect(onView).toHaveBeenCalledWith(category))
  expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining({ label: "Reference", type: "text" }))
})

it("defaults a new relation to categories and saves the selected link limit", async () => {
  const { onAdd } = renderTable(category, undefined, [])
  fireEvent.click(screen.getByRole("button", { name: "Add property" }))
  const dialog = within(screen.getByRole("dialog", { name: "Add property" }))
  fireEvent.change(dialog.getByLabelText("Property name"), { target: { value: "Related categories" } })
  fireEvent.change(dialog.getByLabelText("Property type"), { target: { value: "relation" } })
  expect(dialog.getByLabelText("Relation target")).toHaveValue("record_category")
  expect(dialog.getByLabelText("How many links per record?")).toHaveValue("one")
  await waitFor(() => expect(dialog.getByRole("option", { name: /Multiple links/ })).toBeEnabled())
  fireEvent.change(dialog.getByLabelText("How many links per record?"), { target: { value: "many" } })
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining({ type: "relation", relationTarget: "record_category", relationCardinality: "many" })))
})

it("keeps single-link authoring available while the capability is pending or the request fails", async () => {
  jest.mocked(getManyLinkCapability).mockRejectedValueOnce(new Error("Network unavailable"))
  const { onAdd } = renderTable(category, undefined, [])
  fireEvent.click(screen.getByRole("button", { name: "Add property" }))
  fireEvent.change(screen.getByLabelText("Property name"), { target: { value: "Partner" } })
  fireEvent.change(screen.getByLabelText("Property type"), { target: { value: "relation" } })
  expect(screen.getByRole("option", { name: /Multiple links/ })).toBeDisabled()
  expect(await screen.findByText(/Ask an administrator to verify/)).toBeVisible()
  fireEvent.change(screen.getByLabelText("How many links per record?"), { target: { value: "many" } })
  fireEvent.click(screen.getByRole("button", { name: /^Add$/ }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining({ relationCardinality: "one" })))
})

it.each(["currency", "team_member"])("adds %s directly from the property type menu", async type => {
  const { onAdd } = renderTable(category, undefined, [])
  fireEvent.click(screen.getByRole("button", { name: "Add property" }))
  const dialog = within(screen.getByRole("dialog", { name: "Add property" }))
  fireEvent.change(dialog.getByLabelText("Property name"), { target: { value: "New property" } })
  fireEvent.change(dialog.getByLabelText("Property type"), { target: { value: type } })
  if (type === "currency") {
    fireEvent.change(dialog.getByLabelText("Currency", { exact: true }), { target: { value: "mxn" } })
    fireEvent.change(dialog.getByLabelText("Currency format"), { target: { value: "code" } })
  }
  expect(dialog.queryByLabelText("Relation target")).not.toBeInTheDocument()
  fireEvent.click(dialog.getByRole("button", { name: "Add" }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining(type === "currency"
    ? { type: "number", currency: { code: "MXN", display: "code" } }
    : { type: "relation", relationTarget: "team_member" })))
})

it("stores relation edits separately without discarding other links", () => {
  expect(recordPropertyUpdate(record, { key: "field", label: "Owner", field: category.template_fields[2] }, null))
    .toEqual({ relations: { owner: null, historical: "other-id" } })
})

it("exposes separate open and edit actions in the calendar", async () => {
  const date = new Date(2026, 5, 12, 12)
  const onSave = jest.fn().mockResolvedValue({})
  const onOpen = jest.fn()
  render(<RecordsCalendarViews records={[record]} selectedDate={date} viewMode="month"
    onRecordClick={onOpen} onSaveProperty={onSave}
    time={{ currentDate: date, currentTime: date, isToday: () => false, isSameDay: () => false, getCurrentTimePosition: () => 0 }} />)
  expect(within(screen.getByTitle("Open record")).getByRole("group", { name: "Linked team members" }))
    .toContainElement(await screen.findByRole("img", { name: "Alex" }))
  const edit = screen.getByRole("button", { name: "Edit properties for Order A" })
  expect(edit).toHaveClass("[@media(hover:hover)]:opacity-0", "group-hover/record:opacity-100", "focus-visible:opacity-100")
  fireEvent.click(edit)
  fireEvent.click(screen.getByRole("button", { name: "Description Old description" }))
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Updated description" } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(onSave).toHaveBeenCalledWith(record, { description: "Updated description" })
  expect(onOpen).not.toHaveBeenCalled()
  fireEvent.click(screen.getByTitle("Open record"))
  expect(onOpen).toHaveBeenCalledWith(record.id, [record.id])
})