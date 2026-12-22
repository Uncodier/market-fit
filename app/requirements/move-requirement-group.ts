'use server'

import { revalidatePath } from 'next/cache'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { requirementFormSchema } from './schema'
import { changeRequirementStatus } from './status-transition'

export async function moveRequirementGroup(siteId: string, id: string, field: 'status' | 'type' | 'priority', source: string, target: string, updatedAt?: string) {
  if (field !== 'status' && field !== 'type' && field !== 'priority') throw new Error('Unsupported requirement field')
  const allowed = requirementFormSchema.shape[field]
  if (!allowed.safeParse(source).success || !allowed.safeParse(target).success || source === target) throw new Error('Invalid requirement move')
  if (field === 'status') {
    const result = await changeRequirementStatus(id, target, { siteId, status: requirementFormSchema.shape.status.parse(source),
      completionStatus: 'pending', updatedAt: updatedAt ?? '' })
    if (result.error) throw new Error(result.error)
    return
  }
  const client = await requireRowEdit(siteId, id)
  const { data, error } = await client.from('requirements').update({ [field]: target, updated_at: new Date().toISOString() })
    .eq('site_id', siteId).eq('id', id).eq(field, source).eq('completion_status', 'pending').select('id').single()
  if (!data || error) throw new Error('Requirement changed or is no longer editable')
  revalidatePath('/requirements')
  revalidatePath(`/requirements/${id}`)
}