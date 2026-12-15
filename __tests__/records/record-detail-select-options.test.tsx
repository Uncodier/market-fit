import { useState } from "react"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RecordDynamicForm } from "@/app/records/[id]/components/RecordDynamicForm"
import { updateRecordCategory, type RecordCategory, type RecordItem } from "@/app/records/actions"

jest.mock("@/app/records/actions", () => ({ updateRecordCategory: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({ useRelationOptions: () => ({ relationOptions: {} }) }))

const region = { id: "region", name: "Region", type: "select", options: ["London", "Paris, France"] }
const notes = { id: "notes", name: "Notes", type: "text" }
const template: RecordCategory = { id: "cities", site_id: "site", name: "Cities", icon: null, description: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", template_fields: [region, notes] }
const record: RecordItem = { id: "record", site_id: "site", category_id: template.id, title: "Trip", status: "draft",
  created_at: template.created_at, updated_at: template.updated_at, data: {}, relations: {}, description: null }

function Detail({ writable = true }: { writable?: boolean }) {
  const [category, setCategory] = useState(template)
  return <RecordDynamicForm record={{ ...record, category }} fields={category.template_fields} formData={{ Notes: "Unsaved note" }}
    relationsData={{}} title={record.title} status={record.status} onChange={jest.fn()} onStatusChange={jest.fn()}
    onTitleChange={jest.fn()} onCategorySaved={writable ? setCategory : undefined} />
}

beforeEach(() => jest.mocked(updateRecordCategory).mockReset())

it("saves the edited list for the category without changing a record draft", async () => {
  const fields = [{ ...region, options: ["Paris, France", "Madrid, España"] }, notes]
  jest.mocked(updateRecordCategory).mockResolvedValue({ category: { ...template, template_fields: fields } })
  render(<Detail />)
  fireEvent.click(screen.getByRole("button", { name: "Edit options for Region" }))
  const dialog = within(screen.getByRole("dialog"))
  expect(dialog.getByText(/all records in Cities/)).toBeVisible()
  fireEvent.click(dialog.getByRole("button", { name: "Remove option 1" }))
  fireEvent.click(dialog.getByRole("button", { name: "Add Option" }))
  fireEvent.change(dialog.getByRole("textbox", { name: "Option 2" }), { target: { value: "Madrid, España" } })
  fireEvent.click(dialog.getByRole("button", { name: "Save options" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(updateRecordCategory).toHaveBeenCalledWith(template.id, { template_fields: fields }, template.updated_at)
  expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Unsaved note")
  fireEvent.click(screen.getByRole("button", { name: "Edit options for Region" }))
  expect(screen.getByLabelText("Option 2")).toHaveValue("Madrid, España")
})

it("keeps a rejected edit open, and discards it on cancel", async () => {
  jest.mocked(updateRecordCategory).mockResolvedValue({ error: "An existing record uses this option." })
  render(<Detail />)
  const open = screen.getByRole("button", { name: "Edit options for Region" })
  fireEvent.click(open)
  fireEvent.click(screen.getByRole("button", { name: "Remove option 1" }))
  fireEvent.click(screen.getByRole("button", { name: "Save options" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("An existing record uses this option.")
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  fireEvent.click(open)
  expect(screen.getByLabelText("Option 1")).toHaveValue("London")
  expect(updateRecordCategory).toHaveBeenCalledTimes(1)
})

it("does not offer template edits without category write access", () => {
  render(<Detail writable={false} />)
  expect(screen.queryByRole("button", { name: "Edit options for Region" })).not.toBeInTheDocument()
})