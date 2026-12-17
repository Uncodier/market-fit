import { fireEvent, render, screen, within } from "@testing-library/react"
import { TopBarTitle } from "@/app/components/navigation/TopBarTitle"
import { RecordBreadcrumbActions } from "@/app/records/[id]/components/RecordBreadcrumbActions"
import { DemoRecordDetail } from "@/app/records/[id]/components/DemoRecordDetail"
import { openRecordFromView } from "@/app/records/lib/record-navigation"

let mockPath = "/records"
let mockSiteId = "site"
let mockHistory: { path: string; label: string; timestamp: number }[] = []
jest.mock("next/navigation", () => ({ usePathname: () => mockPath, useSearchParams: () => new URLSearchParams(window.location.search) }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ currentSite: { id: mockSiteId } }) }))
jest.mock("@/app/hooks/use-breadcrumb-history", () => ({ useNavigationHistory: () => ({ items: mockHistory, hasHistory: mockHistory.length > 0 }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/components/ui/help-button", () => ({ HelpButton: () => null }))

afterEach(() => {
  mockPath = "/records"
  mockSiteId = "site"
  mockHistory = []
  window.history.replaceState(null, "", mockPath)
  sessionStorage.clear()
})

it("only renders parent links even with a shell title, stored history, or a late title update", () => {
  mockPath = "/records/record-id"
  window.history.replaceState(null, "", `${mockPath}?category=ideas`)
  mockHistory = [{ path: "/records", label: "Records", timestamp: 1 }, { path: mockPath, label: "Old title", timestamp: 2 }]
  const view = render(<TopBarTitle title="Old title" />)
  const crumb = screen.getByRole("navigation", { name: "Breadcrumb" })
  expect(crumb).toHaveTextContent(/^Records$/)
  expect(screen.queryByText("Old title")).not.toBeInTheDocument()
  view.rerender(<><TopBarTitle title="Old title" /><RecordBreadcrumbActions recordId="record-id" siteId="site"
    category={{ id: "ideas", name: "Ideas" }} isSaving={false} /></>)
  fireEvent(window, new CustomEvent("breadcrumb:update", { detail: { path: mockPath, title: "Renamed record" } }))
  expect(screen.queryByText("Renamed record")).not.toBeInTheDocument()
  expect(screen.getAllByRole("listitem").map(item => item.textContent)).toEqual(["Records", "Ideas"])
  expect(screen.getByRole("link", { name: "Records" })).toHaveAttribute("href", "/records")
  expect(screen.getByRole("link", { name: "Ideas" })).toHaveAttribute("href", "/records?category=ideas")
  expect(screen.queryByRole("heading")).not.toBeInTheDocument()
})

it("keeps the demo title only in its read-only document and retains category and neighbor links", () => {
  mockSiteId = "demo-habituall"
  const href = openRecordFromView(mockSiteId, "rec-hab-4", ["rec-hab-4", "rec-hab-5"], "rcat-hab-maintenance")
  mockPath = href.split("?")[0]
  window.history.replaceState(null, "", href)
  const title = "Replace spin bike #4"
  render(<><header><TopBarTitle title={title} /></header><DemoRecordDetail id="rec-hab-4" siteId={mockSiteId} /></>)
  const header = screen.getByRole("banner")
  expect(header).not.toHaveTextContent(title)
  expect(within(header).getByRole("link", { name: "Maintenance tickets" })).toHaveAttribute("href", "/records?category=rcat-hab-maintenance")
  expect(within(header).getByRole("link", { name: "Next record" })).toHaveAttribute("href", href.replace("rec-hab-4", "rec-hab-5"))
  expect(within(header).getByRole("button", { name: "Previous record" })).toBeDisabled()
  expect(screen.getByRole("article")).toContainElement(screen.getByRole("heading", { name: title, level: 1 }))
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
})

it("updates the category breadcrumb, returns to all records, and scopes the title to Records", () => {
  const title = <TopBarTitle title="Records" />
  const view = render(title)
  const publish = (name?: string) => fireEvent(window, new CustomEvent("breadcrumb:update", {
    detail: { path: "/records", title: name || "Records", parentTitle: name ? "Records" : undefined },
  }))
  publish("Sales Weekly Results")
  expect(screen.getByRole("heading", { name: "Sales Weekly Results" })).toHaveAttribute("aria-current", "page")
  publish("Ideas")
  expect(screen.getByRole("heading", { name: "Ideas" })).toBeInTheDocument()
  const onReturn = jest.fn(() => publish())
  window.addEventListener("records:return-to-all", onReturn)
  try {
    fireEvent.click(screen.getByRole("button", { name: "Records" }))
    expect(onReturn).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument()
    publish("Ideas")
    mockPath = "/records/record-id"
    view.rerender(<TopBarTitle title="Records" />)
    expect(screen.queryByRole("heading", { name: "Ideas" })).not.toBeInTheDocument()
  } finally {
    window.removeEventListener("records:return-to-all", onReturn)
    mockPath = "/records"
  }
})