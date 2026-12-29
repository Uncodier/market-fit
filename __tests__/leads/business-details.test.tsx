import React from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import LeadDetailPage from "@/app/leads/[id]/page"
import { getLeadById } from "@/app/leads/actions"
import { apiClient } from "@/app/services/api-client-service"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site-a" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ locale: "es" }) }))
jest.mock("@/app/services/api-client-service", () => ({ apiClient: { post: jest.fn() } }))
jest.mock("@/app/leads/actions", () => ({ getLeadById: jest.fn() }))
jest.mock("@/app/segments/actions", () => ({ getSegments: async () => ({ segments: [] }) }))
jest.mock("@/app/campaigns/actions/campaigns/read", () => ({ getCampaigns: async () => ({ data: [] }) }))
jest.mock("@/app/companies/actions", () => ({ getCompanyById: jest.fn() }))
jest.mock("@/app/commerce/resolve-relation", () => ({ resolveRelationId: jest.fn() }))
jest.mock("@/app/leads/components/AttributionModal", () => ({ AttributionModal: () => null }))
jest.mock("@/app/components/documents/document-list", () => ({ EntityAvatar: () => null }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: () => null }))
const mockContractAccess = {
  verifiedWorkspaceLists: { isAdmin: true, siteId: "site-a" },
  canAccessNavKey: (key: string) => key === "salesContracts",
}
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => mockContractAccess }))
jest.mock("@/app/leads/components/use-lead-detail-actions", () => ({ useLeadDetailActions: () => ({ loading: null }) }))
jest.mock("@/app/leads/components/use-lead-contact-menu", () => ({ useLeadContactMenu: () => ({ onMenuCloseAutoFocus: jest.fn() }) }))
jest.mock("@/app/leads/components/LeadAssigneePicker", () => ({ LeadAssigneePicker: () => null }))
jest.mock("@/app/leads/components/LeadPaymentDialog", () => ({ LeadPaymentDialog: () => null }))
jest.mock("@/app/leads/components/LeadAutomationSnoozeDialog", () => ({ LeadAutomationSnoozeDialog: () => null }))
jest.mock("@/app/leads/components/JourneyView", () => ({ JourneyView: () => null }))
jest.mock("@/app/leads/components/ConversationsView", () => ({ ConversationsView: () => null }))
jest.mock("@/app/leads/components/SalesView", () => ({ SalesView: () => null }))
jest.mock("@/app/leads/components/CommerceView", () => ({ CommerceView: () => null }))
jest.mock("@/app/leads/components/DigitalBehaviorView", () => ({ DigitalBehaviorView: () => null }))
jest.mock("@/app/leads/components/DealsView", () => ({ DealsView: () => null }))
jest.mock("@/app/leads/components/DetailsTab", () => ({ DetailsTab: () => null }))
jest.mock("@/app/leads/components/NotesTab", () => ({ NotesTab: () => null }))
jest.mock("@/app/leads/components/SocialNetworkTab", () => ({ SocialNetworkTab: () => null }))
jest.mock("@/app/leads/components/AddressTab", () => ({ AddressTab: () => null }))
jest.mock("@/app/leads/components/CompanySelector", () => ({ CompanySelector: () => null }))

const action = "Ver datos del negocio"
const lead = { id: "lead-a", name: "Test Lead", site_id: "site-a", created_at: "2026-01-01", company_id: null }

async function openLead(placeId: string | null) {
  jest.spyOn(React, "use").mockReturnValue({ id: lead.id })
  ;(getLeadById as jest.Mock).mockResolvedValue({
    lead: { ...lead, company: placeId ? { google_place_id: placeId } : null },
  })
  ;(apiClient.post as jest.Mock).mockResolvedValue({ success: true, data: { id: placeId, name: "Coffee Co",
    address: "42 Market Street", phone: "+44 2000", website: "https://coffee.example/", attributions: [] } })
  render(<LeadDetailPage params={Promise.resolve({ id: lead.id })} />)
  const tab = await screen.findByRole("tab", { name: "Company" })
  tab.scrollIntoView = jest.fn()
  expect(tab).toHaveAttribute("aria-selected", String(!!placeId))
  expect(screen.queryByText(action)).not.toBeInTheDocument()
  if (!placeId) expect(apiClient.post).not.toHaveBeenCalled()
  return tab
}

function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Open menu" }), { key: "Enter" })
}

afterEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

it("offers Create contract only in the actions menu with the current lead selected", async () => {
  await openLead(null)
  expect(screen.queryByText("Create contract")).not.toBeInTheDocument()
  openMenu()
  const menu = await screen.findByRole("menu")
  expect(within(menu).getByRole("menuitem", { name: "Create contract" }))
    .toHaveAttribute("href", `/contracts/new?lead=${lead.id}`)
})

it("hides Create contract without access to contracts", async () => {
  jest.spyOn(mockContractAccess, "canAccessNavKey").mockReturnValue(false)
  await openLead(null)
  openMenu()
  expect(await screen.findByRole("menu")).toBeInTheDocument()
  expect(screen.queryByText("Create contract")).not.toBeInTheDocument()
})

it.each(["menu", "tab"])("opens business leads in Company and reuses the lookup via the %s", async path => {
  const tab = await openLead("ChIJ_test")
  expect(await screen.findByText("42 Market Street")).toBeInTheDocument()
  expect(screen.getByText("+44 2000")).toHaveAttribute("href", "tel:+44 2000")
  expect(screen.getByText("https://coffee.example/")).toHaveAttribute("href", "https://coffee.example/")
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Info" }))
  expect(tab).toHaveAttribute("aria-selected", "false")
  if (path === "menu") {
    openMenu()
    const item = await screen.findByRole("menuitem", { name: action })
    expect(apiClient.post).toHaveBeenCalledTimes(1)
    fireEvent.click(item)
  } else {
    fireEvent.mouseDown(tab)
  }
  const panel = await screen.findByRole("tabpanel", { name: "Company" })
  expect(await within(panel).findByText("Coffee Co")).toBeInTheDocument()
  expect(tab).toHaveAttribute("aria-selected", "true")
  expect(screen.queryByText(action)).not.toBeInTheDocument()
  expect(apiClient.post).toHaveBeenCalledTimes(1)
  expect(apiClient.post).toHaveBeenCalledWith("/api/finder/businesses",
    { action: "details", site_id: "site-a", leadId: lead.id }, { includeAuth: true })
  if (path === "menu") {
    expect(tab).toHaveFocus()
    expect(tab.scrollIntoView).toHaveBeenCalled()
  }
})

it("keeps Company available without a business action or lookup for ordinary leads", async () => {
  const tab = await openLead(null)
  fireEvent.mouseDown(tab)
  expect(tab).toHaveAttribute("aria-selected", "true")
  openMenu()
  expect(await screen.findByRole("menu")).toBeInTheDocument()
  expect(screen.queryByText(action)).not.toBeInTheDocument()
  expect(apiClient.post).not.toHaveBeenCalled()
})