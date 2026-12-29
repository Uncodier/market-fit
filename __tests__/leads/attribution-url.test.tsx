import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { LeadActionsMenu } from "@/app/leads/components/LeadActionsMenu"
import { LeadAttributionOptions } from "@/app/leads/components/LeadAttributionOptions"
import { LeadCardOptions } from "@/app/leads/components/LeadCardOptions"
import { LeadRowMenu } from "@/app/leads/components/lead-row-menu"
import { attributionDefaults, buildLeadAttributionUrl } from "@/app/leads/attribution-url"
import type { Lead } from "@/app/leads/types"
import { siteMembersService } from "@/app/services/site-members-service"
import { copyToClipboard } from "@/app/utils/clipboard"
import { issueLeadAttributionLink } from "@/app/leads/attribution-actions"

const mockSite = {
  id: "site-a", url: "https://shop.test/pricing?lang=en&lead_id=old&utm_campaign=old#plans",
  resource_urls: [{ key: "Documentation", url: "https://shop.test/docs" }],
}
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock("@/app/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "me" } }) }))
let mockInsert = true
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => ({ can: (command: string) => command === "select" || mockInsert }) }))
jest.mock("@/app/leads/attribution-actions", () => ({ issueLeadAttributionLink: jest.fn() }))
jest.mock("@/app/services/site-members-service", () => ({ siteMembersService: { getAssigneeOptions: jest.fn() } }))
jest.mock("@/app/utils/clipboard", () => ({ copyToClipboard: jest.fn() }))
jest.mock("@/app/leads/components/LeadPaymentDialog", () => ({ LeadPaymentDialog: () => null }))
jest.mock("@/app/leads/components/LeadAutomationSnoozeDialog", () => ({ LeadAutomationSnoozeDialog: () => null }))

const lead = {
  site_id: "site-a", id: "lead-a", name: "Alex Smith", origin: "LinkedIn", status: "new",
  segment_id: "seg-a", campaign_id: "spring", assignee_id: "colleague", email: "lead@example.test",
} as Lead
const options = {
  segments: [{ id: "seg-a", name: "Partners" }, { id: "seg-b", name: "Retail", url: "https://shop.test/retail" }],
  campaigns: [{ id: "spring", title: "Spring", siteId: "site-a" }, { id: "other", title: "Other site", siteId: "site-b" }],
}
const action = "Generate attribution URL"
const reference = "efab0000-0000-4000-8000-000000000001"
const preview = () => screen.getByRole("textbox", { name: "Attribution URL" }) as HTMLTextAreaElement
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

function setup(kind: "row" | "card" | "detail", count = 1, record = lead) {
  const handlers = { loading: null, onResearch: jest.fn(), onFollowUp: jest.fn(), onInvalidate: jest.fn(), onEdit: jest.fn(), onConversation: jest.fn() }
  const onClick = jest.fn()
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <LeadAttributionOptions.Provider value={options}>
      <div onClick={onClick}>
        {kind === "row" ? <LeadRowMenu lead={record} leadCount={count} success={null} {...handlers} /> :
          kind === "card" ? <LeadCardOptions lead={record} /> : <LeadActionsMenu lead={record} {...handlers} />}
      </div>
    </LeadAttributionOptions.Provider>
  </SWRConfig>)
  const trigger = screen.getByRole("button", { name: /Open actions|Options for|Open menu/ })
  const open = () => fireEvent.keyDown(trigger, { key: "Enter", code: "Enter" })
  open()
  return { trigger, open, onClick }
}

beforeEach(() => {
  jest.clearAllMocks()
  mockInsert = true
  jest.mocked(issueLeadAttributionLink).mockResolvedValue({ reference })
  jest.mocked(siteMembersService.getAssigneeOptions).mockResolvedValue([{ id: "me", name: "Current" }, { id: "colleague", name: "Sam" }])
  jest.mocked(copyToClipboard).mockResolvedValue(true)
})

it.each(["row", "card", "detail"] as const)("opens a ready-to-copy URL from the %s menu without navigating", async kind => {
  const { onClick, trigger } = setup(kind)
  expect(siteMembersService.getAssigneeOptions).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("menuitem", { name: action }))
  expect(screen.getByRole("dialog")).toHaveTextContent(lead.name)
  expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  expect(await screen.findByRole("option", { name: "Sam (assignee)" })).toBeInTheDocument()
  expect(siteMembersService.getAssigneeOptions).toHaveBeenCalledWith(mockSite.id)
  expect(screen.queryByText("Other site")).not.toBeInTheDocument()
  expect(screen.getByLabelText("Attributed to")).toHaveDisplayValue("You")
  expect(screen.getByLabelText("Segment")).toHaveDisplayValue("Partners")
  expect(screen.getByLabelText("Campaign")).toHaveDisplayValue("Spring")
  await waitFor(() => expect(preview().value).toContain(reference))
  expect(issueLeadAttributionLink).toHaveBeenCalledWith(expect.objectContaining({
    siteId: "site-a", lead_id: lead.id, user_id: "me", origin: "https://shop.test",
  }))
  const url = new URL(preview().value)
  expect(url.pathname + url.hash).toBe("/pricing#plans")
  expect(Object.fromEntries(url.searchParams)).toEqual({
    lang: "en", mk_ref: reference, segment_id: "seg-a", utm_campaign: "spring", campaign_id: "spring",
    utm_source: "linkedin", utm_medium: "social", utm_content: "introduction",
  })
  fireEvent.click(screen.getByRole("button", { name: "Copy URL" }))
  expect(copyToClipboard).toHaveBeenCalledWith(url.href)
  fireEvent.click(screen.getByRole("button", { name: "Done" }))
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(onClick).not.toHaveBeenCalled()
})

it("updates the preview, supports manual copy and resets the draft on reopen", async () => {
  const { open } = setup("row")
  fireEvent.click(screen.getByRole("menuitem", { name: action }))
  await screen.findByText("Sam (assignee)")
  change("Attributed to", "colleague")
  change("Segment", "seg-b")
  change("Campaign", "")
  change("Source", "newsletter")
  expect(screen.getByLabelText("Medium")).toHaveValue("email")
  change("Content", "offer")
  change("Search term (optional)", "tea & coffee")
  expect(screen.getByRole("button", { name: "Copy URL" })).toBeDisabled()
  await waitFor(() => expect(preview().value).toContain(reference))
  expect(new URL(preview().value).searchParams.has("utm_campaign")).toBe(false)
  change("Destination", "resource-0")
  expect(new URL(preview().value).pathname).toBe("/docs")
  change("Destination", "segment")
  const url = new URL(preview().value)
  expect(url.pathname).toBe("/retail")
  expect(issueLeadAttributionLink).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: "colleague" }))
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ mk_ref: reference, segment_id: "seg-b", utm_content: "offer", utm_term: "tea & coffee" })
  jest.mocked(copyToClipboard).mockResolvedValue(false)
  fireEvent.click(screen.getByRole("button", { name: "Copy URL" }))
  expect(copyToClipboard).toHaveBeenCalledWith(url.href)
  await waitFor(() => expect(preview().selectionStart).toBe(0))
  expect(preview().selectionEnd).toBe(url.href.length)
  change("Destination URL", "javascript:void(0)")
  expect(preview()).toHaveValue("")
  expect(screen.getByRole("button", { name: "Copy URL" })).toBeDisabled()
  fireEvent.click(screen.getByRole("button", { name: "Close" }))
  open()
  fireEvent.click(screen.getByRole("menuitem", { name: action }))
  expect(screen.getByLabelText("Destination URL")).toHaveValue(mockSite.url)
  expect(screen.getByLabelText("Segment")).toHaveValue("seg-a")
})

it.each([[2, "site-a"], [1, "site-b"]] as const)("hides the action for %i leads in %s", (count, site_id) => {
  setup("row", count, { ...lead, site_id })
  expect(screen.queryByRole("menuitem", { name: action })).not.toBeInTheDocument()
})

it("requires permission to create a completed action", () => {
  mockInsert = false
  setup("row")
  expect(screen.queryByRole("menuitem", { name: action })).not.toBeInTheDocument()
  expect(issueLeadAttributionLink).not.toHaveBeenCalled()
})

it("does not offer an untracked fallback if issuance fails", async () => {
  jest.mocked(issueLeadAttributionLink).mockResolvedValueOnce({ error: "Unavailable" })
  setup("row")
  fireEvent.click(screen.getByRole("menuitem", { name: action }))
  await screen.findByText("Unavailable")
  expect(preview()).toHaveValue("")
  expect(screen.getByRole("button", { name: "Copy URL" })).toBeDisabled()
})

it("never substitutes contact data for missing attribution or keeps stale IDs", () => {
  const params = attributionDefaults({ ...lead, segment_id: null, campaign_id: null, origin: lead.email }, "me")
  expect(buildLeadAttributionUrl("https://user:pass@shop.test", params, reference)).toBeNull()
  const url = new URL(buildLeadAttributionUrl("https://shop.test?segment_id=x&utm_campaign=y&user_id=old&user_id=other", params, reference)!)
  expect(Object.fromEntries(url.searchParams)).toEqual({ mk_ref: reference, utm_source: "makinari", utm_medium: "email", utm_content: "introduction" })
})