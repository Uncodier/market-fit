import { render, screen, waitFor } from "@testing-library/react"
import { InsightsTab } from "@/app/records/[id]/components/InsightsTab"
import { publicPromptImageUrl } from "@/app/lib/image-utils"
import { getRecords, getHistoricalRelatedRecords, resolveRelationsForSidebar } from "@/app/records/actions"
import { insightRecord, previewField, relationField } from "./insights-test-fixtures"

jest.mock("@/app/lib/image-utils", () => ({ publicPromptImageUrl: jest.fn() }))
jest.mock("@/app/records/actions", () => ({
  getRecords: jest.fn(),
  getHistoricalRelatedRecords: jest.fn(),
  resolveRelationsForSidebar: jest.fn(),
}))

describe("InsightsTab composition", () => {
  beforeAll(() => {
    global.ResizeObserver = jest.fn().mockImplementation(() => ({ observe: jest.fn(), disconnect: jest.fn() }))
  })
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(publicPromptImageUrl).mockReturnValue("/api/images/prompt?preview=test")
    jest.mocked(getRecords).mockResolvedValue({ records: [], error: null })
    jest.mocked(getHistoricalRelatedRecords).mockResolvedValue({ records: [], error: null })
    jest.mocked(resolveRelationsForSidebar).mockImplementation(async requests => Object.fromEntries(
      requests.flatMap(({ target, ids }) => target === "lead" && ids.includes("customer-1")
        ? [["lead:customer-1", "Example Customer"]] : []),
    ))
  })

  it("preserves the empty state and record metadata", () => {
    render(<InsightsTab fields={[]} formData={{}} />)
    expect(screen.getByText("No data available for insights.")).toBeInTheDocument()
    expect(screen.getByText("Fill out the record fields to generate visualizations.")).toBeInTheDocument()
    expect(screen.getByText("Record Details")).toBeInTheDocument()
    expect(screen.getByText("Uncategorized")).toBeInTheDocument()
    expect(screen.getByText("Unknown")).toBeInTheDocument()
    expect(publicPromptImageUrl).not.toHaveBeenCalled()
  })

  it("shows a separate category chip for each exact selection and no chart for an empty list", () => {
    const tags = { id: "tags", name: "Tags", type: "select", multiple: true, options: ["Blue, green", "Gold"] }
    const { rerender } = render(<InsightsTab fields={[tags]} formData={{ Tags: tags.options }} />)
    expect(screen.getByTitle("Blue, green")).toHaveTextContent("Blue, green")
    expect(screen.getByTitle("Gold")).toHaveTextContent("Gold")
    rerender(<InsightsTab fields={[tags]} formData={{ Tags: [] }} />)
    expect(screen.queryByText("Categories")).not.toBeInTheDocument()
  })

  it("keeps summary, uploaded media, generated previews, and metadata in the same order", async () => {
    const { container } = render(
      <InsightsTab
        fields={[
          previewField,
          { id: "photo", name: "Photo", type: "file" },
          { id: "document", name: "Document", type: "file" },
        ]}
        formData={{ Concept: "draft", Photo: "/uploads/photo.png", Document: "/uploads/document.pdf" }}
        description="Record summary"
        record={{ ...insightRecord({ data: { Concept: "saved" } }), category: { name: "Concepts" } }}
      />,
    )
    await waitFor(() => expect(getRecords).toHaveBeenCalledWith("site-1", "category-1"))
    expect([...container.querySelectorAll("section")].map(section => section.firstElementChild?.textContent)).toEqual([
      "Content Summary", "Media", "Generated Previews", "Record Details",
    ])
    expect(screen.getByText("Record summary")).toHaveClass("line-clamp-6")
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute("src", "/uploads/photo.png")
    expect(screen.getByText("document.pdf")).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: "View File" }).map(link => link.getAttribute("href"))).toEqual([
      "/uploads/photo.png", "/uploads/document.pdf",
    ])
    expect(publicPromptImageUrl).toHaveBeenCalledWith("Illustrate saved beside saved", 512, "site-1")
    expect(publicPromptImageUrl).not.toHaveBeenCalledWith("Illustrate draft beside draft", 512, "site-1")
    expect(screen.getByRole("img", { name: "Concept" })).toHaveAttribute("src", "/api/images/prompt?preview=test")
    expect(screen.getByText("Concepts")).toBeInTheDocument()
    expect(screen.getByText(new Date(insightRecord().created_at).toLocaleString())).toBeInTheDocument()
  })

  it("compares two saved reports without a relation and counts both in activity", async () => {
    const record = insightRecord({ data: { ARR: 4000 } })
    const older = insightRecord({ id: "older", created_at: "2026-01-01T12:00:00Z", data: { ARR: 3500 } })
    jest.mocked(getRecords).mockResolvedValue({ records: [older, record], error: null })
    render(<InsightsTab fields={[{ id: "arr", name: "ARR", type: "number" }]}
      formData={record.data} record={record} />)
    expect(await screen.findByText("+500 vs. previous observation")).toBeInTheDocument()
    expect(screen.getByText("View 2 observations")).toBeInTheDocument()
    for (const label of screen.getAllByText("Total Records")) expect(label.nextElementSibling).toHaveTextContent("2")
    expect(getHistoricalRelatedRecords).not.toHaveBeenCalled()
  })

  it("keeps generated previews in the saved relation while other insights follow the draft", async () => {
    jest.mocked(getRecords).mockResolvedValue({ error: null, records: [
      insightRecord({ id: "previous", relations: { Customer: "customer-1" }, data: { Concept: "related" } }),
      insightRecord({ id: "different", relations: { Customer: "customer-2" }, data: { Concept: "unrelated" } }),
    ] })
    render(
      <InsightsTab
        fields={[previewField, relationField]}
        formData={{ Concept: "draft" }}
        record={insightRecord({ data: { Concept: "saved" }, relations: { Customer: "customer-1" } })}
        relationsData={{ Customer: "customer-2" }}
      />,
    )
    expect(await screen.findByText("Concept - Example Customer")).toBeInTheDocument()
    expect(resolveRelationsForSidebar).toHaveBeenCalledWith([{ target: "lead", ids: ["customer-2", "customer-1"] }], "site-1")
    expect(getHistoricalRelatedRecords).toHaveBeenCalledWith("category-1", "Customer", "customer-2")
    expect(screen.getAllByRole("img").map(img => img.getAttribute("alt"))).toEqual(["related", "saved"])
    expect(publicPromptImageUrl).not.toHaveBeenCalledWith("Illustrate unrelated beside unrelated", 512, "site-1")
    expect(publicPromptImageUrl).toHaveBeenCalledWith("Illustrate saved beside saved", 512, "site-1")
    expect(screen.getByRole("img", { name: "saved" }).parentElement).toHaveClass("border-primary")
  })
})