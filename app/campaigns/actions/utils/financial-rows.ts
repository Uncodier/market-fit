import type { SupabaseClient } from "@supabase/supabase-js"
import type { Campaign } from "@/app/types"
import { MAX_COST_QUERIES, readCostPages } from "@/app/api/costs/cost-paging"
import { campaignFinancials, type Expense, type CampaignSale } from "../../financials"

export async function financialRows<T extends { id: string }>(
  client: SupabaseClient, table: "transactions" | "sales", columns: string, siteId: string, campaignId?: string,
) {
  if (!siteId || (campaignId !== undefined && !campaignId)) throw new Error("Missing financial scope")
  return readCostPages<T>(async (after, limit) => {
    let query = client.from(table).select(columns).eq("site_id", siteId).order("id").limit(limit)
    if (campaignId) query = query.eq("campaign_id", campaignId)
    else {
      query = query.not("campaign_id", "is", null)
      if (table === "sales") query = query.eq("status", "completed")
    }
    if (after) query = query.gt("id", after)
    const { data, error } = await query
    return { data: data as unknown as T[] | null, error }
  }, row => row.id, { remaining: MAX_COST_QUERIES })
}

type Linked = { id: string; campaign_id: string }
function byCampaign<T extends Linked>(rows: T[]) {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(row.campaign_id) ?? []
    group.push(row)
    groups.set(row.campaign_id, group)
  }
  return groups
}

export async function withFinancials(client: SupabaseClient, siteId: string, campaigns: Campaign[]) {
  if (!campaigns.length) return []
  const [expenses, sales] = await Promise.all([
    financialRows<Linked & Expense>(client, "transactions", "id,campaign_id,type,amount,currency", siteId).then(byCampaign),
    financialRows<Linked & CampaignSale>(client, "sales", "id,campaign_id,status,amount,currency", siteId).then(byCampaign),
  ])
  return campaigns.map(campaign => ({
    ...campaign, ...campaignFinancials(campaign, expenses.get(campaign.id) ?? [], sales.get(campaign.id) ?? []),
  }))
}
