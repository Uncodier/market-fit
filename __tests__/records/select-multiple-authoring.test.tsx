import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { CategoryTemplateEditor } from "@/app/records/components/CategoryTemplateEditor"
import { RecordsTableProperties } from "@/app/records/components/RecordsTableProperties"
import { RecordSelectOptionsDialog } from "@/app/records/[id]/components/RecordSelectOptionsDialog"
import { updateRecordCategory, type RecordCategory } from "@/app/records/actions"

jest.mock("@/app/records/actions", () => ({ updateRecordCategory: jest.fn() }))
jest.mock("@/app/components/ui/emoji-picker", () => ({ EmojiPicker: () => null }))

const tags = { id: "tags", name: "labels", type: "select", label: "Tags", required: true,
  options: ["Review, urgent", "Ready"], optionColors: [{ value: "Ready", color: "#ab1234" }] }
const note = { id: "note", name: "note", type: "text" }
const category: RecordCategory = { id: "reports", name: "Reports", icon: null, description: null,
  site_id: "site", template_fields: [tags, note], created_at: "2026-12-01", updated_at: "2026-12-02" }
const toggle = { name: "Allow multiple selections" }

const originalObserver = globalThis.ResizeObserver
beforeAll(() => { globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
afterAll(() => { globalThis.ResizeObserver = originalObserver })

it("quick-add saves a multi-select with its options and starts the next select in single mode", async () => {
  const onAdd = jest.fn().mockResolvedValue({})
  render(<RecordsTableProperties activeCategory={category} categories={[category]} onAdd={onAdd}
    onManage={jest.fn()} onViewCategory={jest.fn()} />)

  async function addSelect(label: string, multiple: boolean) {
    fireEvent.click(screen.getByRole("button", { name: "Add property" }))
    expect(screen.queryByRole("switch", toggle)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Property name"), { target: { value: label } })
    fireEvent.change(screen.getByLabelText("Property type"), { target: { value: "select" } })
    const control = screen.getByRole("switch", toggle)
    expect(control).not.toBeChecked()
    if (multiple) fireEvent.click(control)
    fireEvent.click(screen.getByRole("button", { name: "Add Option" }))
    fireEvent.change(screen.getByLabelText("Option 1"), { target: { value: "People, places" } })
    fireEvent.change(screen.getByLabelText("Color for option 1"), { target: { value: "#123456" } })
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  }

  await addSelect("Topics", true)
  expect(onAdd).toHaveBeenCalledWith(category, expect.objectContaining({ type: "select", label: "Topics", multiple: true,
    options: ["People, places"], optionColors: [{ value: "People, places", color: "#123456" }] }))
  await addSelect("Primary topic", false)
  const single = onAdd.mock.calls[1][1]
  expect(single).toMatchObject({ type: "select", label: "Primary topic" })
  expect(single).not.toHaveProperty("multiple")
})

it.each([false, true])("edits an existing template field with multiple initially %s without changing other settings", async enabled => {
  const multi = { ...tags, multiple: true }
  const onSave = jest.fn().mockResolvedValue(undefined)
  const onClose = jest.fn()
  render(<CategoryTemplateEditor isOpen category={{ ...category, template_fields: [enabled ? multi : tags, note] }}
    initialFieldId={tags.id} onSave={onSave} onClose={onClose} />)
  const control = screen.getByRole("switch", toggle)
  expect(control).toHaveAttribute("aria-checked", String(enabled))
  fireEvent.click(control)
  fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(onSave.mock.calls[0][0].template_fields).toStrictEqual([enabled ? tags : multi, note])
})

it("removes the saved multiple flag from the record detail options dialog without changing other template fields", async () => {
  const field = { ...tags, multiple: true }
  const onSaved = jest.fn()
  jest.mocked(updateRecordCategory).mockResolvedValue({ category })
  render(<RecordSelectOptionsDialog category={{ ...category, template_fields: [field, note] }} field={field} onSaved={onSaved} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit options for Tags" }))
  const control = screen.getByRole("switch", toggle)
  expect(control).toBeChecked()
  fireEvent.click(control)
  fireEvent.click(screen.getByRole("button", { name: "Save options" }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(category))
  expect(updateRecordCategory).toHaveBeenCalledWith(category.id, { template_fields: [tags, note] }, category.updated_at)
  expect(jest.mocked(updateRecordCategory).mock.calls[0][1].template_fields?.[0]).not.toHaveProperty("multiple")
})