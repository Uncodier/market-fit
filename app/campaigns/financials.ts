import type { Campaign } from "@/app/types"

export type FinancialCampaign = Campaign & { costs?: ReturnType<typeof campaignFinancials>["costs"] }

export type Movement = { amount: number | string; currency?: string | null }
export type Expense = Movement & { type: string }
export type CampaignSale = Movement & { status: string }

export function campaignRoi(actual: number, spent: number) {
  return spent > 0 ? ((actual - spent) / spent) * 100 : null
}

// Count recorded costs regardless of journal posting, just like the Costs report.
// Never substitute a forecast or a cached remaining balance for a movement.
export function campaignFinancials(campaign: Pick<Campaign, "budget" | "revenue">, expenses: Expense[], sales: CampaignSale[]) {
  const currency = campaign.budget?.currency?.toUpperCase() || "USD"
  const allocated = Number(campaign.budget?.allocated ?? 0)
  const matches = (row: Movement) => (row.currency || "USD").toUpperCase() === currency
  const cents = (row: Movement) => Math.round(Number(row.amount) * 100)
  let fixed = 0
  let variable = 0
  let actual = 0
  for (const expense of expenses) {
    if (!matches(expense)) continue
    if (expense.type === "fixed") fixed += cents(expense)
    else variable += cents(expense)
  }
  for (const sale of sales) {
    if (matches(sale) && sale.status === "completed") actual += cents(sale)
  }
  const total = (fixed + variable) / 100
  return {
    budget: { allocated, remaining: (Math.round(allocated * 100) - fixed - variable) / 100, currency },
    costs: { fixed: fixed / 100, variable: variable / 100, total, currency },
    revenue: { ...campaign.revenue, actual: actual / 100, currency: campaign.revenue?.currency || currency },
  }
}
