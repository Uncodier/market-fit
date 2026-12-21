/** @jest-environment node */
import { PostgrestClient } from "@supabase/postgrest-js"
import { createClient } from "@/lib/supabase/server"
import { getCampaigns } from "@/app/campaigns/actions/campaigns/read"
import { getCampaignTransactions } from "@/app/campaigns/actions/transactions/read"
import { getCampaignSales } from "@/app/campaigns/actions/sales/read"
import { campaignFinancials, campaignRoi } from "@/app/campaigns/financials"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
const campaign = {
  id: "a", site_id: "site", budget: { allocated: 120, remaining: 380, currency: "USD" },
  revenue: { actual: 430, projected: 1800, estimated: 800, currency: "USD" },
}

it("ignores stale stored totals, including after the last expense and sale disappear", () => {
  const summary = campaignFinancials(campaign, [], [])
  expect(summary).toMatchObject({ budget: { remaining: 120 }, costs: { total: 0 },
    revenue: { actual: 0, projected: 1800, estimated: 800 } })
  expect(campaignRoi(500, 0)).toBeNull()
  expect(campaignRoi(0, 50)).toBe(-100)
  expect(campaignRoi(50, 50)).toBe(0)
})

it("separates currencies and counts only completed sales, retaining overspend", () => {
  const result = campaignFinancials(campaign, [
    { amount: "120.10", type: "fixed" }, { amount: 0.2, type: "variable" },
    { amount: 400, type: "variable", currency: "EUR" },
  ], [
    ...["pending", "cancelled", "refunded"].map(status => ({ status, amount: 400 })),
    { status: "completed", amount: 900, currency: "MXN" }, { status: "completed", amount: 240.6 },
  ])
  expect(result.budget.remaining).toBe(-0.3)
  expect(result.costs).toMatchObject({ fixed: 120.1, variable: 0.2, total: 120.3 })
  expect(campaignRoi(result.revenue.actual, result.costs.total)).toBe(100)
})

it("reads all pages under site scope and matches detail and list without mixing campaigns", async () => {
  const fetcher = jest.fn(async (input: RequestInfo | URL) => {
    const { pathname, searchParams: params } = new URL(String(input))
    expect(params.get("site_id")).toBe("eq.site")
    if (pathname === "/campaigns") return Response.json([campaign, { ...campaign, id: "b" }])
    const detail = params.get("campaign_id") === "eq.a"
    const rows = pathname === "/transactions" ? [
      { id: "1", campaign_id: "a", date: "2026-01-01", amount: 20, type: "fixed" },
      { id: "2", campaign_id: "a", date: "2026-01-02", amount: 30, type: "variable" },
      { id: "3", campaign_id: "b", date: "2026-01-03", amount: 40, type: "fixed" },
    ] : [{ id: "4", campaign_id: "a", amount: 100, status: "completed", currency: "USD" }]
    const after = params.get("id")?.slice(3) ?? ""
    return Response.json(rows.filter(row => row.id > after && (!detail || row.campaign_id === "a")).slice(0, 1))
  })
  jest.mocked(createClient).mockResolvedValue(new PostgrestClient("https://test.invalid", { fetch: fetcher }) as never)
  const list = await getCampaigns("site", true)
  const expenses = await getCampaignTransactions("a", "site")
  const sales = await getCampaignSales("a", "site")
  expect(expenses.data?.map(row => row.id)).toEqual(["2", "1"])
  const detail = campaignFinancials(campaign, expenses.data!, sales.data!)
  expect(detail.costs.total).toBe(50)
  expect(detail.revenue.actual).toBe(100)
  expect(list.data?.[0]).toMatchObject(detail)
  expect(list.data?.[1]).toMatchObject({ costs: { total: 40 }, revenue: { actual: 0 } })
})
