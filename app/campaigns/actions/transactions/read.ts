"use server"

import type { TransactionData } from "@/app/types"
import { financialRows } from "../utils/financial-rows"
import { createClient } from "@/lib/supabase/server"
import { transformTransactionData } from "../utils/transformers"

// Get transactions for a campaign
export async function getCampaignTransactions(campaignId: string, siteId: string) {
  try {
    if (!campaignId || !siteId) throw new Error("Missing campaign scope")
    const supabase = await createClient()

    const data = await financialRows<TransactionData>(supabase, "transactions", "*", siteId, campaignId)
    data.sort((a, b) => b.date.localeCompare(a.date))
    return { data: data.map(transformTransactionData), error: null }
  } catch (error) {
    console.error("Error in getCampaignTransactions:", error)
    return { data: null, error: error instanceof Error ? error.message : "An unknown error occurred" }
  }
} 