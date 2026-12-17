import React from "react"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RecordDynamicForm } from "@/app/records/[id]/components/RecordDynamicForm"
import { CategoryTemplateEditor } from "@/app/records/components/CategoryTemplateEditor"
import { getManyLinkCapability, type RecordCategory, type RecordItem } from "@/app/records/actions"
import type { RelationSelect } from "@/app/components/ui/relation-select"

jest.mock("@/app/records/actions", () => ({ deleteRecordCategory: jest.fn(), getManyLinkCapability: jest.fn(async () => true) }))

type SelectProps = React.PropsWithChildren<{ value: string; onValueChange: (value: string) => void }>

const mockSearch = jest.fn()
const mockRelationOptions = jest.fn(() => ({
  relationOptions: {
    "record:category-a": [{ id: "record-a", label: "Category A record" }],
    "record:category-b": [{ id: "record-b", label: "Category B record" }],
  },
  relationErrors: { person: "This relation target is no longer supported." },
  handleSearchChange: mockSearch,
}))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({
  useRelationOptions: (...args: unknown[]) => mockRelationOptions(...args as []),
}))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site-a" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/[id]/components/AIFieldPreview", () => ({ AIFieldPreview: () => null }))
jest.mock("@/app/records/[id]/components/TableWidget", () => ({ TableWidget: () => null }))
jest.mock("@/app/components/ui/emoji-picker", () => ({ EmojiPicker: () => null }))
jest.mock("@/app/components/ui/date-picker", () => ({
  DatePicker: ({ date, setDate }: { date?: Date; setDate: (date?: Date) => void }) => (
    <div>
      <output data-testid="date-value">{date ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}` : "empty"}</output>
      <button onClick={() => setDate(new Date(2026, 2, 8))}>Pick date</button>
    </div>
  ),
}))
jest.mock("@/app/components/ui/select", () => {
  const Context = React.createContext<{ value: string; onValueChange: (value: string) => void }>({ value: "", onValueChange: () => {} })
  return {
    Select: ({ value, onValueChange, children }: SelectProps) => <Context.Provider value={{ value, onValueChange }}>{children}</Context.Provider>,
    SelectTrigger: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>,
    SelectValue: () => null,
    SelectContent: ({ children }: React.PropsWithChildren) => {
      const { value, onValueChange } = React.useContext(Context)
      return <select aria-label="Select value" value={value} onChange={event => onValueChange(event.target.value)}>{children}</select>
    },
    SelectItem: ({ children, ...props }: React.OptionHTMLAttributes<HTMLOptionElement>) => <option {...props}>{children}</option>,
  }
})
jest.mock("@/app/components/ui/relation-select", () => ({
  RelationSelect: ({ label, options, allowCreate, onValueChange, onSearchChange }: React.ComponentProps<typeof RelationSelect>) => (
    <div data-testid={`picker-${label}`} data-allow-create={String(allowCreate)}>
      {options.map(option => <button key={option.id} onClick={() => onValueChange({ mode: "existing", ...option })}>{option.label}</button>)}
      <button onClick={() => onValueChange({ mode: "create", label: "Unexpected value" })}>Attempt create {label}</button>
      <button onClick={() => onValueChange(null)}>Clear {label}</button>
      <button onClick={() => onSearchChange?.("query")}>Search {label}</button>
    </div>
  ),
}))

const field = (name: string, type: string, extra = {}) => ({ id: name, name, type, ...extra })
const baseProps = { title: "Original title", status: "draft", record: { site_id: "site-a" } as RecordItem,
  onTitleChange: jest.fn(), onStatusChange: jest.fn(), relationsData: {}, formData: {} }

describe("RecordDynamicForm field repairs", () => {
  beforeEach(() => jest.clearAllMocks())

  it("edits the record title even without template fields", () => {
    const onChange = jest.fn()
    render(<RecordDynamicForm {...baseProps} fields={[]} onChange={onChange} />)
    const title = screen.getByRole("textbox", { name: "Title" })
    expect(title).toHaveValue("Original title")
    fireEvent.change(title, { target: { value: "Updated title" } })
    expect(baseProps.onTitleChange).toHaveBeenCalledWith("Updated title")
    expect(onChange).not.toHaveBeenCalled()
  })

  it("keeps Published, Active and a custom saved status visible in the detail editor", () => {
    render(<RecordDynamicForm {...baseProps} status="in review" fields={[]} onChange={jest.fn()} />)
    const status = screen.getByRole("combobox", { name: "Select value" })
    expect(status).toHaveValue("in review")
    expect(within(status).getByRole("option", { name: "Active" })).toBeInTheDocument()
    expect(within(status).getByRole("option", { name: "Published" })).toBeInTheDocument()
  })

  it("does not load relation options under a different active site", () => {
    render(<RecordDynamicForm {...baseProps} record={{ site_id: "other-site" } as RecordItem}
      onChange={jest.fn()} fields={[field("client", "relation", { relationTarget: "lead" })]} />)
    expect(mockRelationOptions).toHaveBeenCalledWith(expect.any(Array), undefined, { lead: [] })
  })

  it("explains that multiple member links are not access assignments when editing a record", () => {
    render(<RecordDynamicForm {...baseProps} onChange={jest.fn()} fields={[
      field("reviewers", "relation", { label: "Reviewers", relationTarget: "team_member", relationCardinality: "many" }),
    ]} />)
    expect(within(screen.getByRole("group", { name: "Reviewers" })).getByText(/do not grant record access/)).toBeVisible()
  })

  it("exposes stable accessible names for field groups and text inputs", () => {
    render(<RecordDynamicForm {...baseProps} onChange={jest.fn()} fields={[
      field("reference", "text", { label: "Reference" }),
      field("notes", "description", { label: "Notes" }),
      field("place", "location", { label: "Place" }),
    ]} />)
    for (const name of ["Reference", "Notes", "Place"]) {
      expect(screen.getByRole("group", { name })).toBeInTheDocument()
      expect(screen.getByRole("textbox", { name })).toBeInTheDocument()
    }
  })

  it("edits a long URL in a wrapping text control without changing its stored value", () => {
    const url = `https://example.org/${"application/".repeat(25)}`
    const onChange = jest.fn()
    render(<RecordDynamicForm {...baseProps} fields={[field("web", "text", { label: "Web" })]}
      formData={{ web: url }} onChange={onChange} />)
    const web = screen.getByRole("textbox", { name: "Web" })
    expect(web.tagName).toBe("TEXTAREA")
    expect(web).toHaveValue(url)
    fireEvent.change(web, { target: { value: `${url}apply` } })
    expect(onChange).toHaveBeenCalledWith("web", `${url}apply`, "field")
  })

  it("shows numeric zero and keeps label separate from the storage key", () => {
    const onChange = jest.fn()
    render(<RecordDynamicForm {...baseProps} onChange={onChange} fields={[field("count", "number", { label: "Quantity", min: 0, max: 10 })]} formData={{ count: 0 }} />)
    const input = screen.getByRole("spinbutton", { name: "Quantity" })
    expect(input).toHaveValue(0)
    expect(input).toHaveAttribute("min", "0")
    fireEvent.change(input, { target: { value: "3" } })
    expect(onChange).toHaveBeenLastCalledWith("count", 3, "field")
    fireEvent.change(input, { target: { value: "" } })
    expect(onChange).toHaveBeenLastCalledWith("count", null, "field")
  })

  it("uses date-only serialization and local display", () => {
    const onChange = jest.fn()
    render(<RecordDynamicForm {...baseProps} onChange={onChange} fields={[field("day", "date")]}
      record={{ ...baseProps.record, category: { primary_date_field_id: "day" } as RecordCategory }} formData={{ day: "2026-03-08" }} />)
    expect(screen.getByText("Primary date for Insights")).toBeInTheDocument()
    expect(screen.getByTestId("date-value")).toHaveTextContent("2026-3-8")
    fireEvent.click(screen.getByText("Pick date"))
    expect(onChange).toHaveBeenLastCalledWith("day", "2026-03-08", "field")
    fireEvent.click(screen.getByRole("button", { name: "Clear day" }))
    expect(onChange).toHaveBeenLastCalledWith("day", null, "field")
  })

  it("distinguishes optional unset, false and true booleans", () => {
    const onChange = jest.fn()
    const props = { ...baseProps, onChange, fields: [field("approved", "boolean")] }
    const { rerender } = render(<RecordDynamicForm {...props} />)
    let select = screen.getAllByRole("combobox")[1]
    expect(select).toHaveValue("unset")
    fireEvent.change(select, { target: { value: "false" } })
    expect(onChange).toHaveBeenLastCalledWith("approved", false, "field")
    rerender(<RecordDynamicForm {...props} formData={{ approved: false }} />)
    select = screen.getAllByRole("combobox")[1]
    expect(select).toHaveValue("false")
    fireEvent.change(select, { target: { value: "true" } })
    expect(onChange).toHaveBeenLastCalledWith("approved", true, "field")
    fireEvent.change(select, { target: { value: "unset" } })
    expect(onChange).toHaveBeenLastCalledWith("approved", null, "field")
  })

  it("closes enum creation and uses category-specific relation lookup and search", () => {
    const onChange = jest.fn()
    const fields = [field("state", "select", { options: ["Open"] }), field("first", "relation", { relationTarget: "record", targetCategoryId: "category-a" }), field("second", "relation", { relationTarget: "record", targetCategoryId: "category-b" })]
    render(<RecordDynamicForm {...baseProps} fields={fields} onChange={onChange} relationsData={{ first: "record-a" }} />)
    for (const name of ["state", "first", "second"]) {
      expect(screen.getByTestId(`picker-${name}`)).toHaveAttribute("data-allow-create", "false")
      fireEvent.click(screen.getByText(`Attempt create ${name}`))
    }
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText("Open"))
    expect(onChange).toHaveBeenLastCalledWith("state", "Open", "field")
    fireEvent.click(screen.getByText("Category B record"))
    expect(onChange).toHaveBeenLastCalledWith("second", "record-b", "relation")
    fireEvent.click(screen.getByText("Search first"))
    expect(mockSearch).toHaveBeenLastCalledWith("record:category-a", "query")
    expect(mockRelationOptions).toHaveBeenCalledWith(fields, "site-a", { "record:category-a": ["record-a"], "record:category-b": [] })
  })

  it("preserves links missing from the option page and edits many values as ordered arrays", () => {
    const onChange = jest.fn()
    const retained = "60000000-0000-4000-8000-000000000001"
    const fields = [field("links", "relation", { relationTarget: "record", targetCategoryId: "category-a", relationCardinality: "many" })]
    const props = { ...baseProps, onChange, fields }
    const { rerender } = render(<RecordDynamicForm {...props} relationsData={{ links: [retained] }} />)
    expect(mockRelationOptions).toHaveBeenCalledWith(fields, "site-a", { "record:category-a": [retained] })
    fireEvent.click(screen.getByText("Category A record"))
    expect(onChange).toHaveBeenLastCalledWith("links", [retained, "record-a"], "relation")
    rerender(<RecordDynamicForm {...props} relationsData={{ links: [retained, "record-a"] }} />)
    expect(within(screen.getByTestId("picker-links")).queryByText("Category A record")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: `Remove ${retained} from links` }))
    expect(onChange).toHaveBeenLastCalledWith("links", ["record-a"], "relation")
    rerender(<RecordDynamicForm {...props} relationsData={{ links: ["record-a"] }} />)
    fireEvent.click(screen.getByRole("button", { name: "Remove Category A record from links" }))
    expect(onChange).toHaveBeenLastCalledWith("links", [], "relation")
  })

  it("surfaces relation load errors instead of presenting them as empty results", () => {
    render(<RecordDynamicForm {...baseProps} fields={[field("contact", "relation", { relationTarget: "person" })]} onChange={jest.fn()} />)
    expect(screen.getByRole("alert")).toHaveTextContent("This relation target is no longer supported.")
  })
})

it("only offers date fields for the category default and clears the setting when its field is removed", async () => {
  const category = { id: "cat", name: "Measurements", template_fields: [field("day", "date"), field("count", "number")] } as RecordCategory
  const onSave = jest.fn()
  const { rerender } = render(<CategoryTemplateEditor key="select" isOpen onClose={jest.fn()} category={category} onSave={onSave} />)
  const dateSelect = () => within(screen.getByText("Primary date for Insights").parentElement!).getByRole("combobox")
  const select = dateSelect()
  expect(select).toHaveValue("created")
  expect(screen.queryByRole("option", { name: "count" })).not.toBeInTheDocument()
  fireEvent.change(select, { target: { value: "field:day" } })
  fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ primary_date_field_id: "day" })))
  rerender(<CategoryTemplateEditor key="remove" isOpen onClose={jest.fn()} category={{ ...category, primary_date_field_id: "day" }} onSave={onSave} />)
  expect(dateSelect()).toHaveValue("field:day")
  fireEvent.click(screen.getByRole("button", { name: "Delete field day" }))
  expect(within(screen.getByRole("region", { name: "Deleted fields" }))
    .getByRole("button", { name: "Restore field day" })).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({
    primary_date_field_id: null, template_fields: [field("count", "number"), field("day", "date", { hidden: true, required: false })],
  })))
})

describe("CategoryTemplateEditor field repairs", () => {
  it("keeps existing options verbatim and blocks invalid option rows until corrected", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    const existing = [" Open, pending ", "open", "Open", "Open ", "Multi\nline"]
    const saved = field("stage", "select", { options: existing })
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} initialFieldId="stage"
      category={{ name: "Orders", template_fields: [saved] } as RecordCategory} />)
    const editor = within(screen.getByRole("group", { name: "Options" }))
    expect(editor.getAllByRole("textbox").map(input => (input as HTMLTextAreaElement).value)).toEqual(existing)
    fireEvent.click(editor.getByRole("button", { name: "Add Option" }))
    const added = editor.getByRole("textbox", { name: "Option 6" })
    expect(added).toHaveFocus()
    const save = screen.getByRole("button", { name: "Save Template" })
    fireEvent.click(save)
    expect(screen.getByRole("alert")).toHaveTextContent("stage: Option 6 must not be blank")
    fireEvent.change(added, { target: { value: "Open" } })
    fireEvent.click(save)
    expect(screen.getByRole("alert")).toHaveTextContent("stage: Option 6 is a duplicate")
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.change(added, { target: { value: "Closed, paid" } })
    expect(added).toHaveFocus()
    fireEvent.change(editor.getByLabelText("Color for option 1"), { target: { value: "#112233" } })
    const options = [...existing, "Closed, paid"]
    const optionColors = options.map((value, i) => ({ value, color: (editor.getByLabelText(`Color for option ${i + 1}`) as HTMLInputElement).value }))
    expect(optionColors[0]).toEqual({ value: " Open, pending ", color: "#112233" })
    fireEvent.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      template_fields: [{ ...saved, options, optionColors }],
    })))
  })

  it("moves focus to a remaining option or the add button after removal", () => {
    const onSave = jest.fn()
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} initialFieldId="stage"
      category={{ name: "Orders", template_fields: [field("stage", "select", { options: ["First", "Next", "Last"] })] } as RecordCategory} />)
    const editor = within(screen.getByRole("group", { name: "Options" }))
    fireEvent.click(editor.getByRole("button", { name: "Remove option 1" }))
    expect(editor.getByRole("textbox", { name: "Option 1" })).toHaveValue("Next")
    expect(editor.getByRole("textbox", { name: "Option 1" })).toHaveFocus()
    fireEvent.click(editor.getByRole("button", { name: "Remove option 2" }))
    expect(editor.getByRole("textbox", { name: "Option 1" })).toHaveFocus()
    fireEvent.click(editor.getByRole("button", { name: "Remove option 1" }))
    expect(editor.getByRole("button", { name: "Add Option" })).toHaveFocus()
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Add at least one select option")
    expect(onSave).not.toHaveBeenCalled()
  })

  it("removes option metadata when a select is changed to a different field type", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} initialFieldId="tier"
      category={{ name: "Orders", template_fields: [{ id: "tier", name: "Tier", type: "select", multiple: true, options: ["A"],
        optionColors: [{ value: "A", color: "#445566" }] }] } as RecordCategory} />)
    const type = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "number"))!
    fireEvent.change(type, { target: { value: "text" } })
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ template_fields: [{ id: "tier", name: "Tier", type: "text" }] })))
  })

  it("restores a deleted property with its saved ID and storage key", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    const saved = field("invoice", "text", { label: "Invoice reference", hidden: true, required: false })
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave}
      category={{ name: "Orders", template_fields: [saved] } as RecordCategory} />)
    expect(screen.getByText(/No custom fields defined/)).toBeVisible()
    const deleted = screen.getByRole("region", { name: "Deleted fields" })
    fireEvent.click(within(deleted).getByRole("button", { name: "Restore field Invoice reference" }))
    expect(screen.queryByRole("region", { name: "Deleted fields" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Delete field Invoice reference" })).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      template_fields: [{ ...saved, hidden: false }],
    })))
  })

  it("converts an existing number to Currency without changing its ID, storage key or bounds", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} category={{ id: "cat", name: "Category",
      template_fields: [field("amount", "number", { min: 0, max: 100 })] } as RecordCategory} />)
    fireEvent.click(screen.getByText("amount"))
    const type = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "currency"))!
    fireEvent.change(type, { target: { value: "currency" } })
    fireEvent.change(screen.getByLabelText("Currency", { exact: true }), { target: { value: "eur" } })
    fireEvent.change(screen.getByLabelText("Currency format"), { target: { value: "code" } })
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ template_fields: [
      { id: "amount", name: "amount", type: "number", min: 0, max: 100, currency: { code: "EUR", display: "code" } },
    ] })))
  })

  it("clears incompatible bounds when a new field changes from number to text", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} category={{ id: "cat", name: "Category", template_fields: [] } as unknown as RecordCategory} />)
    fireEvent.click(screen.getByText("Add Field"))
    fireEvent.change(screen.getByLabelText("Field Name (Storage Key)"), { target: { value: "new_field" } })
    const type = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "number"))!
    fireEvent.change(type, { target: { value: "number" } })
    fireEvent.change(screen.getByLabelText("Minimum"), { target: { value: "0" } })
    fireEvent.change(screen.getByLabelText("Maximum"), { target: { value: "10" } })
    fireEvent.change(type, { target: { value: "text" } })
    fireEvent.change(screen.getByLabelText("Minimum Length"), { target: { value: "2" } })
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = onSave.mock.calls[0][0].template_fields[0]
    expect(saved).toMatchObject({ name: "new_field", type: "text", minLength: 2 })
    expect(saved).not.toHaveProperty("min")
    expect(saved).not.toHaveProperty("max")
  })

  it("clears record category scope on target change and relation metadata on type change", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    const category = { id: "cat", name: "Category", template_fields: [field("related", "relation", { relationTarget: "record", targetCategoryId: "target" })] } as RecordCategory
    const { unmount } = render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} category={category} />)
    fireEvent.click(screen.getByText("related"))
    const target = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "lead"))!
    fireEvent.change(target, { target: { value: "lead" } })
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave.mock.calls[0][0].template_fields[0]).toMatchObject({ name: "related", relationTarget: "lead" })
    expect(onSave.mock.calls[0][0].template_fields[0]).not.toHaveProperty("targetCategoryId")
    unmount()
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} category={category} />)
    fireEvent.click(screen.getByText("related"))
    const type = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "number"))!
    fireEvent.change(type, { target: { value: "number" } })
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
    const saved = onSave.mock.calls[1][0].template_fields[0]
    expect(saved).toMatchObject({ name: "related", type: "number" })
    expect(saved).not.toHaveProperty("relationTarget")
    expect(saved).not.toHaveProperty("targetCategoryId")
  })

  it("preserves existing storage keys while saving a label, required flag and zero bound", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} category={{ id: "cat", name: "Category", template_fields: [field("count", "number")] } as RecordCategory} onSave={onSave} />)
    fireEvent.click(screen.getByText("count"))
    expect(screen.getByLabelText("Field Name (Storage Key)")).toBeDisabled()
    fireEvent.change(screen.getByLabelText("Display Label (Optional)"), { target: { value: "Quantity" } })
    fireEvent.change(screen.getByLabelText("Minimum"), { target: { value: "0" } })
    fireEvent.click(screen.getByLabelText("Required"))
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ template_fields: [expect.objectContaining({ name: "count", label: "Quantity", required: true, min: 0 })] })))
  })

  it("offers supplier and category-scoped records but not new person targets", async () => {
    const onSave = jest.fn().mockResolvedValue(undefined)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={onSave} category={{ id: "cat", name: "Category", template_fields: [] } as unknown as RecordCategory} categories={[{ id: "target", name: "Target category" } as RecordCategory]} />)
    fireEvent.click(screen.getByText("Add Field"))
    expect(screen.getByLabelText("Field Name (Storage Key)")).not.toBeDisabled()
    fireEvent.change(screen.getByLabelText("Field Name (Storage Key)"), { target: { value: "related" } })
    const type = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "relation"))!
    fireEvent.change(type, { target: { value: "relation" } })
    expect(screen.getByLabelText("Relation target")).toHaveValue("record_category")
    expect(screen.getByLabelText("How many links per record?")).toHaveValue("one")
    await waitFor(() => expect(screen.getByRole("option", { name: /Multiple links/ })).toBeEnabled())
    fireEvent.change(screen.getByLabelText("How many links per record?"), { target: { value: "many" } })
    expect(screen.getByRole("option", { name: "Supplier" })).toBeEnabled()
    expect(screen.queryByRole("option", { name: /Contact \/ Person/ })).not.toBeInTheDocument()
    const target = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "supplier"))!
    fireEvent.change(target, { target: { value: "record" } })
    expect(screen.getByText("Target Record Category")).toBeInTheDocument()
    expect(screen.getAllByRole("option", { name: "Target category" })).toHaveLength(2)
    const category = screen.getAllByRole("combobox").find(select => [...(select as HTMLSelectElement).options].some(option => option.value === "any"))!
    fireEvent.change(category, { target: { value: "target" } })
    fireEvent.click(screen.getByText("Save Template"))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ template_fields: [expect.objectContaining({ name: "related", relationTarget: "record", targetCategoryId: "target", relationCardinality: "many" })] })))
  })

  it("preserves an existing many setting without offering new many links on an unavailable database", async () => {
    jest.mocked(getManyLinkCapability).mockResolvedValueOnce(false)
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={jest.fn()} initialFieldId="owner"
      category={{ name: "Collection", template_fields: [field("owner", "relation", { relationTarget: "team_member", relationCardinality: "many" })] } as RecordCategory} />)
    expect(await screen.findByText(/Ask an administrator to verify/)).toBeVisible()
    expect(screen.getByRole("option", { name: /Multiple links/ })).toBeDisabled()
    expect(screen.getByLabelText("How many links per record?")).toHaveValue("many")
    expect(screen.getByRole("option", { name: "One link" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Save Template" })).toBeDisabled()
  })

  it("retains the disabled legacy person target", () => {
    render(<CategoryTemplateEditor isOpen onClose={jest.fn()} onSave={jest.fn()} category={{ id: "cat", name: "Category", template_fields: [field("contact", "relation", { relationTarget: "person" })] } as RecordCategory} />)
    fireEvent.click(screen.getByText("contact"))
    expect(screen.getByRole("option", { name: "Contact / Person (Legacy)" })).toBeDisabled()
  })
})