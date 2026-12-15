'use server'

import { z } from 'zod'
import { COMMON_CURRENCIES } from '@/app/lib/currencies'
import { amountSchema } from '@/app/accounting/validation'
import { hasSourceJournal } from '@/app/accounting/source-lifecycle'
import { requirePurchaseAccess } from '@/app/purchases/purchase-access'
import { updateCampaignCosts } from '@/app/campaigns/actions/transactions/updateCampaignCosts'

const uuid = z.string().uuid()
const date = z.string().date()
const amount = amountSchema.refine(value => value > 0)
const ref = uuid.nullish()
const creation = z.object({
  siteId: uuid, type: z.enum(['fixed', 'variable']), amount,
  category: z.string().trim().min(1).max(128), description: z.string().max(1800).optional(),
  currency: z.string().refine(code => COMMON_CURRENCIES.some(c => c.code === code)), date,
  campaignId: ref, locationId: ref, leadId: ref, catalogItemId: ref, catalogCategoryId: ref,
  payable: z.object({ vendorCompanyId: uuid, requestId: uuid, dueDate: date.nullish() }).strict(),
}).strict().refine(value => !value.payable.dueDate || value.payable.dueDate >= value.date)
const settlement = z.object({ siteId: uuid, transactionId: uuid, requestId: uuid, amount }).strict()

export async function createPayableExpense(input: unknown) {
  const parsed = creation.safeParse(input)
  if (!parsed.success) return { data: null, error: 'Invalid payable expense or due date.' }
  const v = parsed.data
  try {
    const { supabase } = await requirePurchaseAccess(v.siteId, 'insert')
    const { data: id, error } = await supabase.rpc('create_expense_payable', {
      p_site_id: v.siteId, p_request_id: v.payable.requestId, p_vendor_id: v.payable.vendorCompanyId,
      p_type: v.type, p_amount: v.amount, p_category: v.category, p_date: v.date, p_currency: v.currency,
      p_due_date: v.payable.dueDate ?? null, p_description: v.description || null,
      p_campaign_id: v.campaignId ?? null, p_location_id: v.locationId ?? null, p_lead_id: v.leadId ?? null,
      p_catalog_item_id: v.catalogItemId ?? null, p_catalog_category_id: v.catalogCategoryId ?? null,
    })
    if (error || id !== v.payable.requestId) return { data: null, error: 'Unable to create this payable expense. Check the creditor, details and request ID.' }
    if (v.campaignId) await updateCampaignCosts(v.campaignId)
    return { data: { id }, error: null }
  } catch {
    return { data: null, error: 'Unable to access payable expense creation.' }
  }
}

export async function settleExpensePayable(input: z.infer<typeof settlement>): Promise<{error: string | null; warning?: string}> {
  const parsed = settlement.safeParse(input)
  if (!parsed.success) return { error: 'Invalid expense payment.' }
  const { siteId, transactionId, requestId, amount } = parsed.data
  try {
    const { supabase } = await requirePurchaseAccess(siteId, 'update')
    // The RPC locks and rereads the visible source. Neither the client-side
    // remaining balance nor the client's idea of the posting state is trusted.
    const { data: previousState, error } = await supabase.rpc('settle_expense_payable', {
      p_site_id: siteId, p_transaction_id: transactionId, p_request_id: requestId, p_amount: amount,
    })
    if (error) return { error: 'Unable to record this expense payment. Refresh the balance and check the amount.' }
    try {
      if (previousState === 'posted' || (previousState === 'pending' && await hasSourceJournal(supabase, siteId, 'expense', transactionId))) {
        const { syncPreviouslyPostedExpense } = await import('@/app/accounting/ensure')
        await syncPreviouslyPostedExpense(transactionId, siteId)
      }
    } catch {
      return { error: null, warning: 'Payment recorded; journal synchronization is pending review.' }
    }
    return { error: null }
  } catch {
    return { error: 'Unable to access expense settlement.' }
  }
}
