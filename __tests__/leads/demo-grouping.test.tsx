import { fireEvent, render, screen, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { DemoClientsList } from "@/app/leads/components/DemoClientsList"

jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => children }))

it("groups fixture clients by segment, preserves detail links and falls back to read-only status columns after search", async () => {
  const previousScroll = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    const { container } = render(<LocalizationProvider preferredLocale="en"><SWRConfig value={{ provider: () => new Map() }}>
      <DemoClientsList siteId="demo-ecom-es-456" />
    </SWRConfig></LocalizationProvider>)
    await screen.findByRole("link", { name: /María García/ })
    const grouping = screen.getByRole("combobox", { name: "Group by" })
    expect(grouping).toHaveAttribute("aria-description", "Group by: No grouping")
    fireEvent.keyDown(grouping, { key: "Enter" })
    fireEvent.click(screen.getByRole("option", { name: "Segment" }))
    const tableSection = within(screen.getByRole("rowgroup", { name: "Compradores Recurrentes" }))
    expect(tableSection.getByRole("link", { name: /María García/ })).toHaveAttribute("href", "/leads/lead-ecom-1")
    expect(tableSection.queryByRole("link", { name: /Ana Martínez/ })).not.toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole("button", { name: "Table view" }), { key: "ArrowDown" })
    fireEvent.click(screen.getByRole("button", { name: "Kanban view" }))
    const boardSection = within(screen.getByRole("region", { name: "B2B Mayoristas" }))
    expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
    expect(boardSection.getByRole("link", { name: /Ana Martínez/ })).toHaveAttribute("href", "/leads/lead-ecom-3")
    fireEvent.change(screen.getByPlaceholderText("Search clients"), { target: { value: "maria garcia" } })
    expect(grouping).toHaveAttribute("aria-description", "Group by: Status")
    expect(screen.getAllByRole("link")).toHaveLength(1)
    expect(within(screen.getByRole("region", { name: "Converted" })).getByRole("link")).toHaveAttribute("href", "/leads/lead-ecom-1")
    expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
    expect(screen.queryByRole("button", { name: "Lead Research" })).not.toBeInTheDocument()
  } finally { HTMLElement.prototype.scrollIntoView = previousScroll }
})