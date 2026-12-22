import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { requirementFormSchema } from './schema'
import type { CompletionStatusType, RequirementStatusType } from './types'

export interface StatusSnapshot {
  siteId: string
  status: RequirementStatusType
  completionStatus: CompletionStatusType
  updatedAt: string
}

const version = z.string().datetime({ offset: true })
const input = z.object({
  siteId: z.string().uuid(), id: z.string().uuid(), updatedAt: version,
  status: requirementFormSchema.shape.status, target: requirementFormSchema.shape.status,
  completionStatus: requirementFormSchema.shape.completionStatus, build: z.boolean(),
})
const unavailable = 'Status change not confirmed. Refresh the requirement before trying again.'

export async function changeRequirementStatus(id: string, target: string, expected: StatusSnapshot, build = false) {
  const parsed = input.safeParse({ ...expected, id, target, build })
  if (!parsed.success || (build && target !== 'in-progress')) return { error: 'Invalid status change. Refresh the requirement.' }
  const { siteId, status, completionStatus, updatedAt } = parsed.data
  const runnable = target === 'backlog' || target === 'in-progress'
  if (runnable && status === 'canceled') return { error: 'A canceled requirement cannot be restarted here.' }
  const reopen = runnable && ['on-review', 'done', 'validated'].includes(status)
  try {
    const client = await requireRowEdit(siteId, id)
    // Compare the exact row shown to the user. Neither a stale edit nor a
    // repeated click can turn into a second execution after the next handoff.
    const { data, error } = reopen
      ? await client.rpc('reopen_requirement_from_web', {
          p_id: id, p_site_id: siteId, p_source: status, p_target: target,
          p_updated_at: updatedAt, p_completion: completionStatus, p_build: build,
        })
      : await client.from('requirements').update({ status: target, updated_at: new Date().toISOString(),
          ...(build ? { cycle: new Date().toISOString() } : {}) })
          .eq('id', id).eq('site_id', siteId).eq('status', status).eq('completion_status', completionStatus)
          .eq('updated_at', updatedAt).select('id,status,completion_status,updated_at').maybeSingle()
    if (error?.code === 'PT423') return { error: 'Execution is busy or on hold. Check the Agents tab before reopening.' }
    if (error?.code === '42501') return { error: 'You do not have permission to change this requirement.' }
    if (error || data?.id !== id || data.status !== target || !version.safeParse(data.updated_at).success ||
        data.completion_status !== (reopen ? 'pending' : completionStatus)) return { error: unavailable }
    revalidatePath('/requirements')
    revalidatePath(`/requirements/${id}`)
    return { data: { status: parsed.data.target, completionStatus: reopen ? 'pending' as const : completionStatus,
      updatedAt: String(data.updated_at), reopened: reopen } }
  } catch {
    return { error: unavailable }
  }
}