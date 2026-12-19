import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { getCreditPackage } from '@/lib/credit-packages'
import { CREDIT_RECEIPT_COOKIE, readReceiptReference } from '@/lib/licenses/receipt-reference'

const headers = { 'Cache-Control': 'private, no-store' }
const input = z.object({ site: z.string().uuid(), receipt: z.string().uuid() }).strict()
const pending = (status = 200) => Response.json({ confirmed: false }, { status, headers })

/** Only the webhook records a completed purchase. Never grant credits on return. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const parsed = input.safeParse(Object.fromEntries(params))
  if (!parsed.success || params.size !== 2) return pending(400)
  const { site, receipt } = parsed.data
  try {
    const access = await requireSiteAccess(request, site, { requireManager: true })
    if (access.error) return pending(access.error.status)
    const session = readReceiptReference(receipt, request.cookies.get(CREDIT_RECEIPT_COOKIE)?.value)
    if (!session) return pending()
    const transaction = `stripe_${session}`
    const { data, error } = await access.supabase.from('payments')
      .select('site_id, transaction_id, transaction_type, payment_method, status, credits, created_at, amount, currency')
      .eq('site_id', site).eq('transaction_id', transaction)
      .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(5000)])).maybeSingle()
    if (error) return pending(503)
    if (!data || data.site_id !== site || data.transaction_id !== transaction || data.payment_method !== 'stripe' ||
        data.status !== 'completed' || data.transaction_type !== 'credits_purchase' || !getCreditPackage(data.credits) ||
        data.currency !== 'USD' || !Number.isFinite(data.amount) || data.amount < 0 || !Number.isFinite(Date.parse(data.created_at))) return pending()
    return Response.json({ confirmed: true, credits: data.credits, amount: data.amount, date: data.created_at }, { headers })
  } catch { return pending(503) }
}