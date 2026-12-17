import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RecordPropertiesButton, RecordPropertyCell } from "@/app/records/components/RecordPropertyEditor"
import type { RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))

const field = { id: "tags", name: "tags", type: "select", label: "Tags", multiple: true, options: ["Red, urgent", "Blue", "Green"],
  optionColors: [{ value: "Red, urgent", color: "#ff0000" }, { value: "Blue", color: "#0000ff" }] }
const property = { key: "field" as const, label: "Tags", field }
const item: RecordItem = { id: "row", title: "Row", site_id: "site", category_id: "cat", description: null, status: "draft",
  category: { id: "cat", name: "Category", site_id: "site", description: null, icon: null, template_fields: [field], created_at: "", updated_at: "" },
  data: { tags: ["Red, urgent", "Blue"], retained: false }, relations: {}, updated_at: "", created_at: "" }

const edit = () => screen.getByRole("button", { name: "Edit Tags for Row" })
const option = (name: string, selected: boolean) => screen.getByRole("option", { name, selected })

function renderCell(record = item) {
  const onSave = jest.fn().mockResolvedValue({})
  render(<><RecordPropertyCell property={property} record={record} onSave={onSave} /><button>Outside</button></>)
  return onSave
}

it("renders each selected chip and saves all inline changes once when focus leaves", async () => {
  const onSave = renderCell()
  expect(within(edit()).getByText("Red, urgent")).toHaveStyle({ backgroundColor: "#ff0000" })
  expect(within(edit()).getByText("Blue")).toHaveStyle({ backgroundColor: "#0000ff" })
  act(() => edit().focus())
  const input = screen.getByRole("combobox", { name: "Tags" })
  expect(input).toHaveFocus()
  expect(fireEvent.mouseDown(option("Green", false))).toBe(false)
  fireEvent.click(option("Green", false))
  fireEvent.click(option("Blue", true))
  expect(option("Green", true)).toBeVisible()
  expect(onSave).not.toHaveBeenCalled()
  act(() => screen.getByRole("button", { name: "Outside" }).focus())
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument())
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave).toHaveBeenCalledWith(item, { data: { retained: false, tags: ["Red, urgent", "Green"] } })
})

it("cancels an inline multi-select draft on Escape", () => {
  const onSave = renderCell()
  act(() => edit().focus())
  fireEvent.click(option("Blue", true))
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Tags" }), { key: "Escape" })
  expect(edit()).toHaveFocus()
  expect(within(edit()).getByText("Blue")).toBeVisible()
  expect(onSave).not.toHaveBeenCalled()
})

it("does not write a reverted legacy value on blur", () => {
  const onSave = renderCell({ ...item, data: { tags: "Red, urgent" } })
  act(() => edit().focus())
  fireEvent.click(option("Blue", false))
  fireEvent.click(option("Blue", true))
  act(() => screen.getByRole("button", { name: "Outside" }).focus())
  expect(edit()).toHaveTextContent("Red, urgent")
  expect(onSave).not.toHaveBeenCalled()
})

it("shows the saved chips in board properties and saves [] after deselecting the last value", async () => {
  const onSave = jest.fn().mockResolvedValue({})
  render(<RecordPropertiesButton record={item} onSave={onSave} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit properties for Row" }))
  const propertyButton = screen.getByRole("button", { name: /Tags/ })
  expect(within(propertyButton).getByText("Blue")).toHaveStyle({ backgroundColor: "#0000ff" })
  expect(within(propertyButton).getByText("Red, urgent")).toHaveStyle({ backgroundColor: "#ff0000" })
  fireEvent.click(propertyButton)
  fireEvent.click(option("Blue", true))
  fireEvent.click(option("Red, urgent", true))
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(onSave).toHaveBeenCalledWith(item, { data: { retained: false, tags: [] } })
})