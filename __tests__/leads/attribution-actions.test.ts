/** @jest-environment node */
import { NextRequest } from "next/server"
import { GET } from "@/app/api/leads/[id]/session-events/route"
import { issueLeadAttributionLink } from "@/app/leads/attribution-actions"
import { attributionDefaults } from "@/app/leads/attribution-url"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import { createClient } from "@/lib/supabase/server"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/auth/api-site-access", () => ({ requireSiteAccess: jest.fn() }))

const siteId = "11111111-1111-4111-8111-111111111111"
const lead = { id: "22222222-2222-4222-8222-222222222222", name: "Lead" }
const actor = "33333333-3333-4333-8333-333333333333"
const ref = "44444444-4444-4444-8444-444444444444"
const input = { ...attributionDefaults(lead, actor), siteId, origin: "https://example.test" }
const db = {
  from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn(), rpc: jest.fn(), auth: { getUser: jest.fn() },
}
const read = (extra = "") => GET(new NextRequest(`https://example.test/api/leads/${lead.id}/session-events?siteId=${siteId}${extra}`),
  { params: Promise.resolve({ id: lead.id }) })

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createClient).mockResolvedValue(db)
  jest.mocked(requireSiteAccess).mockResolvedValue({ supabase: db, role: "owner", userId: actor, userEmail: null })
  db.auth.getUser.mockResolvedValue({ data: { user: { id: actor } } })
  db.maybeSingle.mockResolvedValue({ data: { id: lead.id } })
  db.rpc.mockImplementation(async name => ({ data: name === "user_can" ? true : ref }))
})

it("only issues a reference for a visible lead, without sending an issuer ID or a private URL", async () => {
  expect(await issueLeadAttributionLink(input)).toEqual({ reference: ref })
  expect(db.eq).toHaveBeenCalledWith("site_id", siteId)
  expect(db.eq).toHaveBeenCalledWith("id", lead.id)
  expect(db.rpc).toHaveBeenLastCalledWith("issue_lead_attribution_link", {
    p_site: siteId, p_lead: lead.id, p_member: actor, p_origin: input.origin, p_campaign: null, p_segment: null,
    p_tags: { utm_source: "makinari", utm_medium: "direct", utm_content: "follow_up", utm_term: "" },
  })
})

it("rejects malformed origins, missing write access and hidden leads", async () => {
  expect(await issueLeadAttributionLink({ ...input, origin: "https://example.test/?private" })).toHaveProperty("error")
  expect(db.rpc).not.toHaveBeenCalled()
  db.rpc.mockResolvedValueOnce({ data: false })
  expect(await issueLeadAttributionLink(input)).toHaveProperty("error")
  db.maybeSingle.mockResolvedValue({ data: null })
  expect(await issueLeadAttributionLink(input)).toHaveProperty("error")
  expect((await read()).status).toBe(404)
  expect(db.rpc.mock.calls.map(([name]) => name)).toEqual(["user_can", "user_can"])
})

it("checks filters and site admission before reading the lead-specific event page", async () => {
  expect((await read("&pageSize=101")).status).toBe(400)
  expect(requireSiteAccess).not.toHaveBeenCalled()
  const result = { data: [{ event_name: "Website Visit (attribution link)" }], summary: { pageview: 1 } }
  db.rpc.mockResolvedValueOnce({ data: result })
  const response = await read("&eventType=pageview&page=2")
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.anything(), siteId)
  expect(db.rpc).toHaveBeenCalledWith("lead_digital_behavior", {
    p_site: siteId, p_lead: lead.id, p_page: 2, p_size: 20, p_event: "pageview", p_start: null, p_end: null,
  })
  expect(await response.json()).toEqual(result)
})