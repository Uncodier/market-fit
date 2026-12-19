import 'server-only'
import { cookies } from 'next/headers'
import { createServiceClient } from '@/lib/supabase/server'
import { RECEIPT_COOKIE, readReceiptReference } from '@/lib/licenses/receipt-reference'
import { licenseSku } from '../license-model'

export async function readReceipt(nonce: unknown) {
  const reference = readReceiptReference(nonce, (await cookies()).get(RECEIPT_COOKIE)?.value)
  if (!reference) return null
  try {
    // Bearer proof permits only this scalar, read-only receipt lookup. Never query Stripe, grant or invite here.
    const db = await createServiceClient(true, { access: 'public' })
    const { data, error } = await db.rpc('get_direct_license_receipt', { p_checkout_session_id: reference })
    const result = licenseSku.safeParse(data)
    return !error && result.success ? result.data : null
  } catch { return null }
}