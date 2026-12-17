'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireAccountingAccess } from '@/app/accounting/access'

const editSchema = z.discriminatedUnion('field', [
  z.object({ field: z.literal('source'), target: z.enum(['retail', 'online']) }).strict(),
  z.object({ field: z.literal('segment'), target: z.string().uuid().nullable() }).strict(),
])

/** A classification edit must not replay payments, post a journal or trigger fulfillment. */
export async function moveSaleGroup(siteId: string, saleId: string, updatedAt: string, edit: z.infer<typeof editSchema>) {
  const parsed = editSchema.safeParse(edit)
  if (!parsed.success || !z.string().uuid().safeParse(saleId).success || !z.string().datetime({ offset: true }).safeParse(updatedAt).success) {
    throw new Error('Invalid sale edit')
  }
  const db = await requireAccountingAccess(siteId, 'update')
  const { field, target } = parsed.data
  if (field === 'segment' && target !== null) {
    const { data, error } = await db.from('segments').select('id').eq('site_id', siteId).eq('id', target).maybeSingle()
    if (error || !data) throw new Error('Segment unavailable')
  }
  const { data, error } = await db.from('sales').update({ ...(field === 'source' ? { source: target } : { segment_id: target }),
    updated_at: new Date().toISOString() }).eq('site_id', siteId).eq('id', saleId).eq('updated_at', updatedAt)
    .in('source', ['retail', 'online']).select('id').single()
  if (error || !data) throw new Error('Sale unavailable or changed. Refresh and try again.')
  revalidatePath('/sales')
  revalidatePath(`/sales/${saleId}`)
}