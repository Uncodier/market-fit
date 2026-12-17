import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { RecordPropertyCell } from "@/app/records/components/RecordPropertyEditor"
import type { RecordItem } from "@/app/records/actions"
import type { RecordProperty } from "@/app/records/lib/record-properties"

jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))

const record: RecordItem = { id: "item", title: "Row", description: null, status: "draft", site_id: "site", category_id: "category",
  relations: {}, data: { keep: 0 }, created_at: "2026-01-01", updated_at: "2026-01-01" }
const property = (type: string): RecordProperty => ({ key: "field", label: "Field", field: { name: "field", id: "field", type } })
const item = (value: unknown, extra?: Partial<RecordItem>) => ({ ...record, data: { ...record.data, field: value }, ...extra })
const url = "https://media.example.com/cat.PNG?sig=original"
const edit = () => screen.getByRole("button", { name: "Edit Field for Row" })

it("renders the selected option as one chip, including an option literally named Empty", () => {
  const props = { property: { key: "field" as const, label: "Field", field: { id: "field", name: "field", type: "select",
    options: ["High, urgent", "Empty"], optionColors: [{ value: "High, urgent", color: "#ffff00" }] } }, onSave: jest.fn() }
  const { rerender } = render(<RecordPropertyCell {...props} record={item("High, urgent")} />)
  expect(within(edit()).getByText("High, urgent")).toHaveClass("rounded-full")
  expect(within(edit()).getByText("High, urgent")).toHaveStyle({ backgroundColor: "#ffff00", color: "#000000" })
  rerender(<RecordPropertyCell {...props} record={item("Empty")} />)
  expect(within(edit()).getByText("Empty")).toHaveClass("rounded-full")
  rerender(<RecordPropertyCell {...props} record={item(null)} />)
  expect(edit().querySelector(".rounded-full")).toBeNull()
})

it.each(["text", "file"])("shows the image before its filename and edits the untouched %s value", type => {
  const onSave = jest.fn()
  render(<RecordPropertyCell property={property(type)} record={item(url)} onSave={onSave} />)
  const label = within(edit()).getByText("cat.PNG")
  const image = label.previousElementSibling!.querySelector("img")!
  expect(image).toHaveAttribute("src", url)
  expect(image).toHaveAttribute("loading", "lazy")
  expect(image).toHaveAttribute("decoding", "async")
  expect(image).toHaveAttribute("referrerpolicy", "no-referrer")
  fireEvent.error(image)
  expect(image).not.toBeVisible()
  expect(label).toBeVisible()
  fireEvent.click(edit())
  expect(screen.getByRole("textbox")).toHaveValue(url)
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" })
  expect(onSave).not.toHaveBeenCalled()
})

it("shows a file chip with an icon, and does not mount an image or invoke fetch", () => {
  jest.mocked(fetch).mockClear()
  render(<RecordPropertyCell property={property("file")} record={item("https://media.example.com/Order%201.pdf?sig=token")} onSave={jest.fn()} />)
  const chip = within(edit()).getByText("Order 1.pdf").parentElement!
  expect(chip).toHaveClass("rounded-full")
  expect(chip.querySelector("svg")).not.toBeNull()
  expect(chip.querySelector("img")).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

it.each([true, false])("stacks three lazy images in Notes and long-text fields, leaving editing lossless (Notes: %s)", notes => {
  const raw = "Evidence " + [url, url, "/images/2.png", "/images/3.png", "/images/4.png"].map(src => `![](${src})`).join(" ")
  const prop: RecordProperty = notes ? { key: "description", label: "Field" } : property("description")
  render(<RecordPropertyCell property={prop} record={item(raw, { description: raw })} onSave={jest.fn()} />)
  expect(edit().querySelectorAll("img")).toHaveLength(3)
  expect(within(edit()).getByTitle("More images")).toBeVisible()
  expect(within(edit()).getByText("Evidence")).toBeVisible()
  fireEvent.click(edit())
  expect(screen.getByRole("textbox")).toHaveValue(raw)
})

it("keeps false, true and unset distinct, blocks duplicate pending saves and restores the saved value on error", async () => {
  let resolve!: (result: { error?: string }) => void
  const onSave = jest.fn(() => new Promise<{ error?: string }>(done => { resolve = done }))
  const props = { property: property("boolean"), onSave }
  const { rerender } = render(<RecordPropertyCell {...props} record={item(null)} />)
  const check = screen.getByRole("checkbox", { name: "Field for Row" })
  expect(check).toBePartiallyChecked()
  act(() => check.focus())
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(check)
  fireEvent.click(check)
  expect(check).toBeChecked()
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave).toHaveBeenLastCalledWith(item(null), { data: { keep: 0, field: true } })
  await act(async () => { resolve({ error: "Record changed" }) })
  expect(screen.getByRole("alert")).toHaveTextContent("Record changed")
  expect(check).toBePartiallyChecked()
  rerender(<RecordPropertyCell {...props} record={item(true)} />)
  fireEvent.click(check)
  expect(onSave).toHaveBeenLastCalledWith(item(true), { data: { keep: 0, field: false } })
  await act(async () => { resolve({}) })
  rerender(<RecordPropertyCell {...props} record={item(false)} />)
  expect(check).not.toBeChecked()
  fireEvent.click(screen.getByRole("button", { name: "Clear Field for Row" }))
  expect(onSave).toHaveBeenLastCalledWith(item(false), { data: { keep: 0, field: null } })
  await act(async () => { resolve({}) })
})

it("presents rich read-only values in demos without enabling writes", () => {
  const onSave = jest.fn()
  const demo = { site_id: "demo-habituall" }
  const { rerender, container } = render(<RecordPropertyCell record={item(true, demo)} property={property("boolean")} onSave={onSave} />)
  const check = screen.getByRole("checkbox")
  expect(check).toBeDisabled()
  fireEvent.click(check)
  expect(onSave).not.toHaveBeenCalled()
  rerender(<RecordPropertyCell record={item(url, demo)} property={property("file")} onSave={onSave} />)
  expect(container.querySelector("img")).toHaveAttribute("src", url)
  expect(screen.queryByRole("button")).toBeNull()
})