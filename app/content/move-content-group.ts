'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { readLocationRestrictionState } from '@/lib/permissions/location-boundary'
import { isContentType } from './utils'

export type ContentMoveField = 'type' | 'segment' | 'campaign' | 'rating' | 'status'

export async function moveContentGroup(siteId: string, id: string, revision: string, field: ContentMoveField, target: string | null) {
  if (!z.string().datetime({ offset: true }).safeParse(revision).success) throw new Error('Invalid content revision')
  const db = await requireRowEdit(siteId, id)
  if (await readLocationRestrictionState(db) !== false) throw new Error('Content editing unavailable')
  const now = new Date().toISOString()
  const patch: Record<string, string | number | null> = { updated_at: now }
  if (field === 'type' && isContentType(target)) patch.type = target
  else if (field === 'rating' && (target === null || /^[0-5]$/.test(target))) patch.performance_rating = target === null ? null : Number(target)
  else if (field === 'status' && target && ['draft', 'review', 'approved', 'published', 'archived'].includes(target)) {
    patch.status = target
    if (target === 'published') patch.published_at = now
  } else if (field === 'segment' || field === 'campaign') {
    if (target !== null) {
      if (!z.string().uuid().safeParse(target).success) throw new Error('Invalid relation')
      const { data, error } = await db.from(field === 'segment' ? 'segments' : 'campaigns').select('id')
        .eq('site_id', siteId).eq('id', target).maybeSingle()
      if (!data || error) throw new Error('Relation unavailable')
    }
    patch[field === 'segment' ? 'segment_id' : 'campaign_id'] = target
  } else throw new Error('Invalid content move')
  const { data, error } = await db.from('content').update(patch).eq('id', id).eq('site_id', siteId).eq('updated_at', revision).select('id').single()
  if (error || !data) throw new Error('Content changed or is no longer editable')
  revalidatePath('/content')
  revalidatePath(`/content/${id}`)
}