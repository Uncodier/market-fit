import { fireEvent, render, screen, within } from "@testing-library/react"
import { RecordsPageHeader } from "@/app/records/components/RecordsPageHeader"
import { RecordsToolbar } from "@/app/records/components/RecordsToolbar"

jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: () => true }))
jest.mock("@/app/context/LayoutContext", () => ({
  useLayout: () => ({ isLayoutCollapsed: true }),
}))
jest.mock("@/app/hooks/use-command-k", () => ({ useCommandK: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: () => "" }),
}))
jest.mock("@/app/components/ui/date-range-picker", () => ({
  CalendarDateRangePicker: () => <button>Choose dates</button>,
}))

function headerProps(isMobile: boolean) {
  return {
    isMobile,
    isSidebarCollapsed: true, toggleSidebar: jest.fn(),
  }
}

describe("Records page header", () => {
  it("always renders the sticky mobile header and opens filters in one click", () => {
    const props = headerProps(true)
    const { container } = render(
      <RecordsPageHeader {...props}>
        <RecordsToolbar searchQuery="" onSearchChange={jest.fn()}
          groupBy="status" onGroupChange={jest.fn()} dateRange={null} onDateChange={jest.fn()}
          sortBy="newest" onSortChange={jest.fn()} viewType="table" onViewChange={jest.fn()} />
      </RecordsPageHeader>,
    )

    expect(container.querySelector("[data-toolbar-font]")).toHaveClass("sticky", "md:sticky", "min-h-[var(--workspace-header-height)]")
    expect(screen.queryByRole("button", { name: "Show categories" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Show record toolbar" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Hide record toolbar" })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("button", { name: "Table view" }), { key: "ArrowDown" })
    fireEvent.click(screen.getByRole("button", { name: "Graph view", pressed: false }))
    fireEvent.click(screen.getByRole("button", { name: "Search & Filters" }))
    const filters = screen.getByRole("dialog", { name: "Search & Filters" })
    expect(within(filters).getByPlaceholderText("Search records...")).toBeInTheDocument()
    expect(within(filters).getByRole("combobox", { name: "Group by" })).toBeInTheDocument()
  })

  it("always shows the desktop toolbar without show and hide controls", () => {
    const props = headerProps(false)
    const { container } = render(<RecordsPageHeader {...props}>Options</RecordsPageHeader>)
    expect(container.firstElementChild).toHaveClass("md:sticky", "md:top-[var(--topbar-height,64px)]", "min-h-[var(--workspace-header-height)]")
    expect(container.firstElementChild).toHaveClass("bg-background/80", "backdrop-blur")
    expect(container.firstElementChild).not.toHaveClass("bg-card")
    expect(screen.getByText("Options")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Show record toolbar" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Hide record toolbar" })).not.toBeInTheDocument()
  })
})