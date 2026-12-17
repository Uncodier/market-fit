import type { ReactNode } from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import LeadsPage from "@/app/leads/page"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { navigateToLead } from "@/lib/navigation/navigation-helpers"
import { useLeadsKanban } from "@/app/leads/hooks/use-leads-kanban"
import type { Lead } from "@/app/leads/types"

const mockSite = { id: "10000000-0000-4000-8000-000000000001" }
const mockStages = {}
const mockRows = Array.from({ length: 12 }, (_, i) => ({
  id: `lead-${i}`, name: `Person ${i}`, email: `person${i}@example.test`, status: "new",
  company: { name: "One Company" }, origin: i === 11 ? null : i % 2 ? "Referral" : "Website",
  created_at: `2026-01-${String(12 - i).padStart(2, "0")}T00:00:00Z`,
} as Lead))
let mockLeads = mockRows
let mockUpdateAllowed = true
const mockResearch = jest.fn()
const mockFollowUp = jest.fn()
const mockAssign = jest.fn()

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }), useOptionalSite: () => ({ currentSite: mockSite }) }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => ({ siteId: mockSite.id, capabilities: { update: mockUpdateAllowed }, can: () => mockUpdateAllowed }) }))
jest.mock("@/app/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "me" } }) }))
jest.mock("@/app/hooks/use-command-k", () => ({ useCommandK: jest.fn() }))
jest.mock("@/lib/navigation/navigation-helpers", () => ({ navigateToLead: jest.fn() }))
jest.mock("@/app/leads/hooks/use-leads-data", () => ({ useLeadsData: () => ({ dbLeads: mockLeads, hasLeadsData: true, listEmpty: false,
  segments: [], userData: {}, searchQuery: "", loading: false, searchTotalCount: null, allLeadsTotalCount: null, mutateLeads: jest.fn() }) }))
jest.mock("@/app/leads/hooks/use-lead-journey-stages", () => ({ useLeadJourneyStages: () => ({ leadJourneyStages: mockStages, reloadingLeads: new Set() }) }))
jest.mock("@/app/leads/hooks/use-leads-kanban", () => ({ useLeadsKanban: jest.fn(() => ({ kanbanPagination: {}, totalCounts: {} })) }))
jest.mock("@/app/components/use-kanban-journey-stages", () => ({ useKanbanJourneyStages: () => ({ leadJourneyStages: {} }) }))
jest.mock("@/app/leads/actions", () => ({}))
jest.mock("@/app/services/api-client-service", () => ({ apiClient: {} }))
jest.mock("@/app/leads/components/use-lead-table-actions", () => ({ useLeadTableActions: () => ({
  assigningLeads: {}, loadingActions: {}, successActions: {}, handleLeadResearch: mockResearch,
  handleLeadFollowUp: mockFollowUp, handleToggleAssignee: mockAssign,
}) }))
jest.mock("@/app/leads/components/NewLeadMessage", () => ({ NewLeadMessageDialog: () => null }))
jest.mock("@/app/leads/components/LeadPaymentDialog", () => ({ LeadPaymentDialog: () => null }))
jest.mock("@/app/leads/components/LeadAutomationSnoozeDialog", () => ({ LeadAutomationSnoozeDialog: () => null }))
jest.mock("@/app/leads/components/LeadsTransferActions", () => ({ LeadsTransferActions: () => null }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: ReactNode }) => children }))

function chooseGroup(label: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Group by" }), { key: "Enter" })
  fireEvent.click(screen.getByRole("option", { name: label }))
}

function renderPage() {
  return render(<LocalizationProvider preferredLocale="en"><LeadsPage /></LocalizationProvider>)
}

const scroll = HTMLElement.prototype.scrollIntoView
beforeEach(() => { jest.clearAllMocks(); mockUpdateAllowed = true; mockLeads = mockRows; HTMLElement.prototype.scrollIntoView = jest.fn() })
afterEach(() => { HTMLElement.prototype.scrollIntoView = scroll })

it("pages grouped leads in displayed order, retains single-row and selection actions, and restores the native company aggregate", () => {
  renderPage()
  expect(screen.getByRole("combobox", { name: "Group by" })).toHaveAttribute("aria-description", "Group by: Company")
  expect(screen.getByText("12 people")).toBeVisible()
  chooseGroup("Origin")
  expect(screen.getByRole("rowgroup", { name: "Referral" })).toHaveTextContent("Person 1")
  expect(screen.queryByText("Person 11")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "2" }))
  expect(screen.getByRole("rowgroup", { name: "Website" })).toHaveTextContent("Person 10")
  expect(screen.getByRole("rowgroup", { name: "Not set" })).toHaveTextContent("Person 11")
  expect(screen.getByText(/leads loaded \(total unavailable\)/)).toHaveTextContent("11 – 12 of 12 matching leads")
  const person = within(screen.getByText("Person 10").closest("tr")!)
  fireEvent.keyDown(person.getByRole("button", { name: "Open actions" }), { key: "Enter" })
  fireEvent.click(screen.getByRole("menuitem", { name: "Lead Research" }))
  expect(mockResearch).toHaveBeenCalledWith("lead-10")
  expect(navigateToLead).not.toHaveBeenCalled()
  fireEvent.click(person.getByText("Person 10"))
  expect(navigateToLead).toHaveBeenCalledWith(expect.objectContaining({ leadId: "lead-10", origin: { siteId: mockSite.id, rows: mockRows.slice(10) } }))
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all on page" }))
  expect(person.getByRole("checkbox")).toBeChecked()
  fireEvent.click(screen.getByRole("button", { name: "1" }))
  expect(screen.getByRole("checkbox", { name: "Select all on page" })).not.toBeChecked()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  chooseGroup("Company")
  fireEvent.click(screen.getByText("12 people"))
  expect(screen.getByText("Person 11")).toBeVisible()
})

it("keeps alternate board actions and navigation separate from drag, status counts and pagination", () => {
  const { container } = renderPage()
  fireEvent.keyDown(screen.getByRole("button", { name: "Table view" }), { key: "ArrowDown" })
  fireEvent.click(screen.getByRole("button", { name: "Kanban view" }))
  const handles = () => container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')
  expect(handles()).toHaveLength(12)
  expect(screen.getByRole("heading", { name: "Lost" })).toBeVisible()
  chooseGroup("Origin")
  expect(handles()).toHaveLength(0)
  expect(useLeadsKanban).toHaveBeenLastCalledWith(mockSite, "kanban", false, expect.any(Function), undefined, false)
  const referral = within(screen.getByRole("region", { name: "Referral" }))
  expect(referral.getByRole("heading", { name: "Referral" })).toBeVisible()
  fireEvent.click(referral.getAllByRole("button", { name: "Lead Follow Up" })[0])
  fireEvent.click(referral.getAllByRole("button", { name: "AI" })[0])
  expect(mockFollowUp).toHaveBeenCalledWith("lead-1")
  expect(mockAssign).toHaveBeenCalledWith("lead-1")
  expect(navigateToLead).not.toHaveBeenCalled()
  fireEvent.click(referral.getByRole("button", { name: /Person 1 person1@/ }))
  const ordered = [1, 3, 5, 7, 9, 0, 2, 4, 6, 8, 10, 11].map(i => mockRows[i])
  expect(navigateToLead).toHaveBeenCalledWith(expect.objectContaining({ leadId: "lead-1", origin: { siteId: mockSite.id, rows: ordered } }))
  chooseGroup("Status")
  expect(handles()).toHaveLength(12)
  expect(useLeadsKanban).toHaveBeenLastCalledWith(mockSite, "kanban", false, expect.any(Function), undefined, true)
})

it("reveals the next native status page even when the returned leads were already in the list cache", () => {
  mockLeads = Array.from({ length: 51 }, (_, i) => ({ ...mockRows[0], id: `page-${i}`, name: `Paged ${i}` }))
  let page = 1
  const loadMore = jest.fn(async () => { page++ })
  jest.mocked(useLeadsKanban).mockImplementation(() => ({
    kanbanPagination: { new: { page, hasMore: page === 1, isLoading: false } }, totalCounts: { new: 51 }, handleLoadMoreKanban: loadMore,
  }))
  const { rerender } = renderPage()
  fireEvent.keyDown(screen.getByRole("button", { name: "Table view" }), { key: "ArrowDown" })
  fireEvent.click(screen.getByRole("button", { name: "Kanban view" }))
  expect(screen.queryByText("Paged 50")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Load More" }))
  expect(loadMore).toHaveBeenCalledWith("new")
  rerender(<LocalizationProvider preferredLocale="en"><LeadsPage /></LocalizationProvider>)
  expect(screen.getByText("Paged 50")).toBeVisible()
})

it('exposes field and native drag handles only for a verified writer, not when access is revoked', () => {
  mockLeads = mockRows.map(lead => ({ ...lead, raw_origin: lead.origin, site_id: mockSite.id, updated_at: '2026-01-01T00:00:00Z' }))
  const { container, rerender } = renderPage()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Table view' }), { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('button', { name: 'Kanban view' }))
  chooseGroup('Origin')
  expect(container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')).toHaveLength(12)
  mockUpdateAllowed = false
  rerender(<LocalizationProvider preferredLocale="en"><LeadsPage /></LocalizationProvider>)
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  chooseGroup('Status')
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
})