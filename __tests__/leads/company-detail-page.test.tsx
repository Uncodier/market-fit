import React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import LeadDetailPage from "@/app/leads/[id]/page"
import { getLeadById, updateLead } from "@/app/leads/actions"
import { getCompanies, getCompanyById } from "@/app/companies/actions"
import { resolveRelationId } from "@/app/commerce/resolve-relation"
import { toast } from "sonner"
import type { Company } from "@/app/companies/types"
import type { Lead } from "@/app/leads/types"
import type { SingleLeadResponse } from "@/app/leads/action-schemas"

jest.mock("@/app/leads/price-list-actions", () => ({
  getLeadPriceListOptions: async () => ({ data: [{ id: "price-vip", name: "VIP", currency: "USD", is_active: true }] }),
}))

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site-a" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/leads/actions", () => ({ getLeadById: jest.fn(), updateLead: jest.fn(), deleteLead: jest.fn() }))
jest.mock("@/app/segments/actions", () => ({ getSegments: async () => ({ segments: [] }) }))
jest.mock("@/app/campaigns/actions/campaigns/read", () => ({ getCampaigns: async () => ({ data: [] }) }))
jest.mock("@/app/companies/actions", () => ({ getCompanies: jest.fn(), getCompanyById: jest.fn(), updateCompany: jest.fn() }))
jest.mock("@/app/commerce/resolve-relation", () => ({ resolveRelationId: jest.fn() }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock("@/app/leads/components/LeadDetail", () => ({
  LeadDetail: (props: { lead: Lead; onUpdateLead: (id: string, data: Partial<Lead>) => Promise<void> }) => {
    const { CompanyTab } = jest.requireActual("@/app/leads/components/CompanyTab")
    const { LeadPriceListField } = jest.requireActual("@/app/leads/components/LeadPriceListField")
    return <>
      <CompanyTab {...props} showEmpty={false} onToggleEmpty={() => {}} />
      <LeadPriceListField siteId="site-a" value={props.lead.default_price_list_id || null} showEmpty
        onCommit={(id: string | null) => props.onUpdateLead(props.lead.id, { default_price_list_id: id })} />
    </>
  },
}))
jest.mock("@/app/leads/components/LeadIdentityHeader", () => ({
  LeadIdentityHeader: ({ lead }: { lead: Lead }) => <div data-testid="header-company">
    {lead.company?.name || lead.companies?.name || "No company"}
  </div>,
}))
jest.mock("@/app/leads/components/JourneyView", () => ({ JourneyView: () => null }))
jest.mock("@/app/leads/components/ConversationsView", () => ({ ConversationsView: () => null }))
jest.mock("@/app/leads/components/SalesView", () => ({ SalesView: () => null }))
jest.mock("@/app/leads/components/CommerceView", () => ({ CommerceView: () => null }))
jest.mock("@/app/leads/components/DigitalBehaviorView", () => ({ DigitalBehaviorView: () => null }))
jest.mock("@/app/leads/components/DealsView", () => ({ DealsView: () => null }))
jest.mock("@/app/leads/components/LeadDetailSkeleton", () => ({ LeadDetailSkeleton: () => null }))
jest.mock("@/app/leads/components/StatusSegmentBar", () => ({ StatusSegmentBar: () => null }))
jest.mock("@/app/leads/components/AttributionModal", () => ({ AttributionModal: () => null }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
jest.mock("@/app/components/ui/responsive-tabs-list", () => ({ ResponsiveTabsList: () => null }))

const oldCompany: Company = { id: "company-old", name: "Old Company", created_at: "2026-01-01", updated_at: "2026-01-01" }
const newCompany: Company = { ...oldCompany, id: "company-new", name: "New Company" }
const lead: Lead = {
  id: "lead-a", name: "Test Lead", company_id: oldCompany.id, company: oldCompany,
  email: "lead@example.com", personal_email: null, phone: null, position: null,
  segment_id: null, campaign_id: null, status: "new", created_at: "2026-01-01",
  updated_at: "2026-01-01", last_contact: null, origin: null, birthday: null,
  language: null, social_networks: null, address: null, notes: null,
}
const params = Promise.resolve({ id: lead.id })

async function open() {
  render(<LeadDetailPage params={params} />)
  await waitFor(() => expect(screen.queryByText("Loading company...")).not.toBeInTheDocument())
  const name = await screen.findByText("Old Company", { selector: "div[title]" })
  await act(async () => fireEvent.click(name))
  fireEvent.change(screen.getByPlaceholderText("Select company..."), { target: { value: "New Company" } })
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, "log").mockImplementation(() => {})
  jest.spyOn(React, "use").mockReturnValue({ id: lead.id })
  jest.mocked(getLeadById).mockResolvedValue({ lead } as SingleLeadResponse)
  jest.mocked(updateLead).mockResolvedValue({ success: true })
  jest.mocked(getCompanies).mockResolvedValue({ companies: [oldCompany], error: null })
  jest.mocked(getCompanyById).mockImplementation(async (id) => ({ company: id === oldCompany.id ? oldCompany : newCompany, error: null }))
  jest.mocked(resolveRelationId).mockImplementation(async (_entity, value) => ({
    id: value?.mode === "existing" ? value.id : value ? newCompany.id : null, error: null,
  }))
})
afterEach(() => {
  jest.restoreAllMocks()
  document.cookie = "market_fit_demo_site_id=; Max-Age=0; path=/"
})

it("opens the demo client linked by subscriptions without requesting a live lead", async () => {
  document.cookie = "market_fit_demo_site_id=demo-ecom-es-456; path=/"
  jest.mocked(React.use).mockReturnValue({ id: "lead-ecom-1" })
  await act(async () => {
    render(<LeadDetailPage params={Promise.resolve({ id: "lead-ecom-1" })} />)
  })
  expect(await screen.findByRole("heading", { name: "María García" })).toBeInTheDocument()
  expect(screen.getByRole("link", { name: "Back to clients" })).toHaveAttribute("href", "/leads")
  expect(getLeadById).not.toHaveBeenCalled()
  expect(updateLead).not.toHaveBeenCalled()
})

it("sends the resolved company ID to the lead mutation and refreshes the header and editor", async () => {
  await open()
  fireEvent.click(screen.getByText('Use "New Company"'))
  fireEvent.click(screen.getByRole("button", { name: "Save company" }))
  await waitFor(() => expect(screen.getByTestId("header-company")).toHaveTextContent("New Company"))
  expect(updateLead).toHaveBeenCalledWith({ id: lead.id, site_id: "site-a", company_id: newCompany.id })
  expect(screen.queryByText("Old Company")).not.toBeInTheDocument()
  const name = await screen.findByText("New Company", { selector: "div[title]" })
  await act(async () => fireEvent.click(name))
  expect(screen.getByPlaceholderText("Select company...")).toHaveValue("New Company")
})

it.each(["response", "exception"])("retains the company draft and previous header after an update %s failure", async (failure) => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  if (failure === "response") jest.mocked(updateLead).mockResolvedValueOnce({ error: "Write denied" })
  else jest.mocked(updateLead).mockRejectedValueOnce(new Error("Write failed"))
  await open()
  fireEvent.click(screen.getByRole("button", { name: "Save company" }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save field"))
  expect(screen.getByPlaceholderText("Select company...")).toHaveValue("New Company")
  expect(screen.getByTestId("header-company")).toHaveTextContent("Old Company")
  expect(toast.success).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Save company" }))
  await waitFor(() => expect(screen.getByTestId("header-company")).toHaveTextContent("New Company"))
})

it("clears relation metadata in the header when the company is unlinked", async () => {
  await open()
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }))
  fireEvent.click(screen.getByRole("button", { name: "Save company" }))
  await waitFor(() => expect(screen.getByTestId("header-company")).toHaveTextContent("No company"))
  expect(updateLead).toHaveBeenCalledWith({ id: lead.id, site_id: "site-a", company_id: null })
  expect(screen.queryByText("Old Company")).not.toBeInTheDocument()
})

it("persists the lead price-list selection through the page and updates the visible value", async () => {
  render(<LeadDetailPage params={params} />)
  fireEvent.click(await screen.findByText("Not specified"))
  fireEvent.change(screen.getByPlaceholderText("Select price list"), { target: { value: "VIP" } })
  fireEvent.keyDown(screen.getByPlaceholderText("Select price list"), { key: "Enter" })
  fireEvent.click(screen.getByRole("button", { name: "Save price list" }))
  await waitFor(() => expect(updateLead).toHaveBeenCalledWith({
    id: lead.id, site_id: "site-a", default_price_list_id: "price-vip",
  }))
  expect(await screen.findByText("VIP (USD)", { selector: "div[title]" })).toBeInTheDocument()
})

it("keeps the price-list editor open when the server rejects the assignment", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  jest.mocked(updateLead).mockResolvedValueOnce({ error: "Write denied" })
  render(<LeadDetailPage params={params} />)
  fireEvent.click(await screen.findByText("Not specified"))
  fireEvent.change(screen.getByPlaceholderText("Select price list"), { target: { value: "VIP" } })
  fireEvent.keyDown(screen.getByPlaceholderText("Select price list"), { key: "Enter" })
  fireEvent.click(screen.getByRole("button", { name: "Save price list" }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save field"))
  expect(screen.getByPlaceholderText("Select price list")).toHaveValue("VIP (USD)")
  expect(toast.success).not.toHaveBeenCalled()
})