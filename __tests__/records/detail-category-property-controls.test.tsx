import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RecordCategoryProperties } from "@/app/records/[id]/components/RecordCategoryProperties"
import type { SaveRecordCategoryProperty } from "@/app/records/lib/category-property-change"

const fields = [{ id: "f1", name: "storage_a", label: "Amount" }, { id: "f2", name: "storage_b", label: "Date" }]
function panel(onChange?: SaveRecordCategoryProperty, disabled = false, properties = fields) {
  return <RecordCategoryProperties fields={properties} categoryId="cat / 1" categoryName="Accounts" onChange={onChange} disabled={disabled}
    renderLabel={field => <span>{field.label}</span>}
    renderValue={field => <input defaultValue="Existing value" aria-label={`Value of ${field.label}`} />} />
}
const button = (name: string) => screen.getByRole("button", { name })
const rename = () => fireEvent.click(button("Edit category property: Amount"))
const nameInput = () => screen.getByRole("textbox", { name: "Property name" })
const changeName = (name: string) => fireEvent.change(nameInput(), { target: { value: name } })
const order = () => screen.getAllByRole("group").filter(el => within(el).queryByRole("textbox", { name: /^Value of / }))
  .map(el => el.getAttribute("aria-label"))
const originalObserver = globalThis.ResizeObserver
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
afterAll(() => { globalThis.ResizeObserver = originalObserver })

it("keeps values independent of category labels, and exposes no authoring without a save callback", () => {
  render(panel())
  expect(order()).toEqual(["Amount", "Date"])
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(screen.queryByRole("status")).not.toBeInTheDocument()
  expect(screen.getByRole("textbox", { name: "Value of Amount" })).toBeEnabled()
})

it("pins the opening save version and sends a trimmed display label by field ID, never a storage key or value", async () => {
  const oldVersion = jest.fn().mockResolvedValue(undefined), nextVersion = jest.fn()
  const { rerender } = render(panel(oldVersion))
  const value = screen.getByRole("textbox", { name: "Value of Amount" })
  fireEvent.change(value, { target: { value: "Unsaved value" } })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  rename()
  const dialog = screen.getByRole("dialog", { name: "Edit category property: Amount" })
  const footer = within(dialog).getByRole("group", { name: "Property actions" })
  expect(within(footer).getAllByRole("button")).toEqual([button("Cancel"), button("Save name")])
  expect(dialog).toHaveAccessibleDescription("Changes apply to all records in Accounts.")
  expect(within(dialog).getByRole("link", { name: "More property settings" })).toHaveAttribute("href", "/records?category=cat+%2F+1&property=f1")
  expect(nameInput()).toHaveValue("Amount")
  expect(nameInput()).toHaveFocus()
  rerender(panel(nextVersion))
  changeName("  Balance  ")
  fireEvent.click(button("Save name"))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(oldVersion).toHaveBeenCalledWith({ kind: "rename", fieldId: "f1", label: "Balance" })
  expect(nextVersion).not.toHaveBeenCalled()
  expect(value).toHaveValue("Unsaved value")
})

it("validates empty names, retains failed drafts, prevents concurrent changes, and allows explicit cancellation", async () => {
  let fail!: (error: Error) => void
  const save = jest.fn(() => new Promise<void>((_, reject) => { fail = reject }))
  render(panel(save)); rename()
  changeName(" "); fireEvent.click(button("Save name"))
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a property name")
  expect(save).not.toHaveBeenCalled()
  changeName("Balance"); fireEvent.click(button("Save name"))
  expect(nameInput()).toBeDisabled()
  expect(button("Cancel")).toBeDisabled()
  expect(button("Saving…")).toBeDisabled()
  expect(button("Add property")).toBeDisabled()
  expect(button("Reorder Date")).toHaveAttribute("aria-disabled", "true")
  fireEvent.keyDown(nameInput(), { key: "Escape" })
  fireEvent.click(button("Saving…"))
  expect(save).toHaveBeenCalledTimes(1)
  await act(async () => fail(new Error("Category changed. Reload the record and try again.")))
  expect(screen.getByRole("alert")).toHaveTextContent("Reload the record")
  expect(nameInput()).toBeEnabled()
  expect(nameInput()).toHaveValue("Balance")
  fireEvent.click(button("Cancel")); rename()
  expect(nameInput()).toHaveValue("Amount")
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("moves by relative IDs without dragging, and rolls back a rejected move without remounting unsaved values", async () => {
  let fail!: (error: Error) => void
  const save = jest.fn(() => new Promise<void>((_, reject) => { fail = reject }))
  render(panel(save)); rename()
  const value = screen.getByRole("textbox", { name: "Value of Date" })
  fireEvent.change(value, { target: { value: "Draft" } })
  expect(button("Move up")).toBeDisabled()
  fireEvent.click(button("Move down"))
  expect(order()).toEqual(["Date", "Amount"])
  expect(save).toHaveBeenCalledWith({ kind: "move", fieldId: "f1", targetId: "f2", placement: "after" })
  await act(async () => fail(new Error("Could not save order.")))
  expect(order()).toEqual(["Amount", "Date"])
  expect(screen.getByRole("alert")).toHaveTextContent("Could not save order")
  expect(screen.getByRole("textbox", { name: "Value of Date" })).toBe(value)
  expect(value).toHaveValue("Draft")
})

it("adds a select property to an empty category using authored choices including exact labels and colors", async () => {
  const save = jest.fn().mockResolvedValue(undefined)
  render(panel(save, false, [])); fireEvent.click(button("Add property"))
  const dialog = screen.getByRole("dialog", { name: "New category property" })
  changeName("Priority")
  fireEvent.change(screen.getByRole("combobox", { name: "Property type" }), { target: { value: "select" } })
  const footer = within(dialog).getByRole("group", { name: "Property actions" })
  const submit = within(footer).getByRole("button", { name: "Add property" })
  expect(within(footer).getAllByRole("button")).toEqual([button("Cancel"), submit])
  fireEvent.click(submit)
  expect(screen.getByRole("alert")).toHaveTextContent("at least one select option")
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button("Add Option"))
  fireEvent.change(screen.getByRole("textbox", { name: "Option 1" }), { target: { value: " High, urgent " } })
  fireEvent.click(screen.getByRole("switch", { name: "Allow multiple selections" }))
  fireEvent.click(submit)
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  expect(save).toHaveBeenCalledWith({ kind: "add", label: "Priority", fieldType: "select", multiple: true,
    options: [" High, urgent "], optionColors: [{ value: " High, urgent ", color: expect.stringMatching(/^#[\da-f]{6}$/i) }] })
})

it("does not submit unchanged names, freezes authoring when disabled but leaves record values editable", () => {
  const save = jest.fn()
  const { rerender } = render(panel(save)); rename(); fireEvent.click(button("Save name"))
  expect(save).not.toHaveBeenCalled()
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  rerender(panel(save, true))
  expect(button("Edit category property: Amount")).toBeDisabled()
  expect(button("Reorder Amount")).toHaveAttribute("aria-disabled", "true")
  expect(button("Add property")).toBeDisabled()
  expect(screen.getByRole("textbox", { name: "Value of Amount" })).toBeEnabled()
})