import { fireEvent, render, screen, within } from "@testing-library/react"
import { useState } from "react"
import { RecordDynamicForm } from "@/app/records/[id]/components/RecordDynamicForm"
import type { RecordCategory, RecordItem } from "@/app/records/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({
  useRelationOptions: () => ({ relationOptions: {}, relationErrors: {}, handleSearchChange: jest.fn() }),
}))

const typeField = { id: "kind", name: "kind", label: "Type", type: "select", options: ["Report", "Invoice", "Loading..."],
  optionColors: [{ value: "Report", color: "#ffffff" }] }
const template: RecordCategory = { id: "documents", site_id: "site", name: "Documents", icon: null, description: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", template_fields: [typeField] }
const record: RecordItem = { id: "record", site_id: "site", category_id: template.id, category: template, title: "Document", status: "draft",
  created_at: template.created_at, updated_at: template.updated_at, data: {}, relations: {}, description: null }

function renderDetail(selected?: string | string[], fields = template.template_fields) {
  const onChange = jest.fn()
  function Detail() {
    const [value, setValue] = useState(selected)
    return <RecordDynamicForm record={record} fields={fields} formData={{ kind: value }} relationsData={{}}
      title={record.title} status={record.status} onChange={(name, next, type) => { setValue(next); onChange(name, next, type) }}
      onStatusChange={jest.fn()} onTitleChange={jest.fn()} />
  }
  render(<Detail />)
  return onChange
}

it("labels the picker once and lets the user choose a record value without editing the field definition", () => {
  const onChange = renderDetail("Report")
  const row = within(screen.getByRole("group", { name: "Type" }))
  expect(row.getByText("Type")).toBeVisible()
  expect(row.getByText("Report")).toHaveStyle({ backgroundColor: "#ffffff" })
  expect(screen.queryByRole("button", { name: /edit options/i })).not.toBeInTheDocument()
  fireEvent.click(row.getByRole("textbox", { name: "Type" }))
  fireEvent.click(screen.getByText("Invoice"))
  expect(onChange).toHaveBeenCalledWith("kind", "Invoice", "field")
})

it("renders an option literally named Loading... as a selected value rather than a loading state", () => {
  renderDetail("Loading...")
  expect(screen.getByRole("textbox", { name: "Type" })).toHaveValue("Loading...")
  expect(screen.getByText("Loading...")).toHaveClass("rounded-full")
})

it("reads a legacy selection, toggles exact options repeatedly and emits an empty array on clearing", () => {
  const other = "Invoice, urgent"
  const onChange = renderDetail("Report", [{ ...typeField, options: ["Report", other], multiple: true }])
  const row = within(screen.getByRole("group", { name: "Type" }))
  expect(row.getByText("Report")).toHaveStyle({ backgroundColor: "#ffffff" })
  const input = row.getByRole("combobox", { name: "Type" })
  fireEvent.click(input)
  const list = screen.getByRole("listbox", { name: "Type" })
  expect(list).toHaveAttribute("aria-multiselectable", "true")
  fireEvent.change(input, { target: { value: "urgent" } })
  fireEvent.keyDown(input, { key: "Enter" })
  expect(onChange).toHaveBeenLastCalledWith("kind", ["Report", other], "field")
  expect(row.getByText(other)).toBeVisible()
  fireEvent.click(within(list).getByRole("option", { name: "Report", selected: true }))
  expect(onChange).toHaveBeenLastCalledWith("kind", [other], "field")
  fireEvent.click(within(list).getByRole("option", { name: other, selected: true }))
  expect(onChange).toHaveBeenLastCalledWith("kind", [], "field")
  expect(row.queryByText(other)).not.toBeInTheDocument()
})

it.each(["one", "many"] as const)("shows the label once for a %s-link relation picker", relationCardinality => {
  renderDetail(undefined, [{ id: "related", name: "related", label: "Related", type: "relation", relationTarget: "record", relationCardinality }])
  const row = within(screen.getByRole("group", { name: "Related" }))
  expect(row.getByText("Related")).toBeVisible()
  expect(row.getByRole(relationCardinality === "many" ? "combobox" : "textbox", { name: "Related" })).toBeVisible()
})