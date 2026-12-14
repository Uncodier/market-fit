import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SaveResponseAsRecordDialog } from "@/app/components/simple-messages-view/components/SaveResponseAsRecordDialog"
import { createResponseRecord, getResponseRecordCategories } from "@/app/records/response-record-actions"
import { useRelationOptions } from "@/app/records/hooks/useRelationOptions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/records/response-record-actions", () => ({ createResponseRecord: jest.fn(), getResponseRecordCategories: jest.fn() }))
jest.mock("@/app/records/hooks/useRelationOptions", () => ({ useRelationOptions: jest.fn() }))

beforeAll(() => { Element.prototype.scrollIntoView = jest.fn() })

it("saves a response with two links to records from the configured category", async () => {
  const fields = [{ name: "Projects", type: "relation", relationTarget: "record", targetCategoryId: "projects", relationCardinality: "many" as const }]
  jest.mocked(getResponseRecordCategories).mockResolvedValue({ categories: [{ id: "notes", name: "Notes", template_fields: fields }] })
  jest.mocked(createResponseRecord).mockResolvedValue({ success: true })
  jest.mocked(useRelationOptions).mockReturnValue({ relationErrors: {}, handleSearchChange: jest.fn(), relationOptions: {
    "record:projects": [{ id: "alpha", label: "Alpha" }, { id: "beta", label: "Beta" }],
  } })
  const onOpenChange = jest.fn()
  render(<SaveResponseAsRecordDialog open onOpenChange={onOpenChange} response="Meeting summary" />)
  const categories = await screen.findByRole("combobox")
  fireEvent.keyDown(categories, { key: "ArrowDown" })
  const notes = await screen.findByRole("option", { name: "Notes" })
  fireEvent.keyDown(notes, { key: "Enter" })
  for (const name of ["Alpha", "Beta"]) {
    const picker = screen.getByRole("combobox", { name: "Projects" })
    fireEvent.keyDown(picker, { key: "ArrowDown" })
    expect(screen.getByRole("option", { name })).toBeVisible()
    fireEvent.keyDown(picker, { key: "Enter" })
    await screen.findByRole("button", { name: `Remove ${name} from Projects` })
  }
  fireEvent.click(screen.getByRole("button", { name: "Save record" }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(createResponseRecord).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "notes", relations: { Projects: ["alpha", "beta"] } }))
})