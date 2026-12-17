'use server'

import { revalidatePath } from 'next/cache'
import { requireRowEdit } from '@/lib/permissions/require-row-edit'
import { canClearTaskField, taskMoveValue, type TaskMoveField } from './task-move-fields'

/** Same scalar edits as task details; never run the status/priority reorder workflow here. */
export async function moveTaskGroup(siteId: string, id: string, field: TaskMoveField, source: string | null, target: string | null) {
  if (field !== 'stage' && field !== 'type' && field !== 'lead_id' && field !== 'assignee') throw new Error('Unsupported task field')
  if (source === target || taskMoveValue(field, source) === undefined || taskMoveValue(field, target) === undefined ||
    (target === null && !canClearTaskField(field))) throw new Error('Invalid task move')

  const db = await requireRowEdit(siteId, id)
  if (field === 'lead_id' && target !== null) {
    const { data, error } = await db.from('leads').select('id').eq('site_id', siteId).eq('id', target).maybeSingle()
    if (error || !data) throw new Error('Lead unavailable')
  }
  if (field === 'assignee' && target !== null) {
    const { data, error } = await db.from('site_members').select('id').eq('site_id', siteId).eq('user_id', target)
      .eq('status', 'active').eq('license_suspended', false).eq('manually_disabled', false).maybeSingle()
    if (error || !data) throw new Error('Assignee unavailable')
  }

  const update = db.from('tasks').update({ [field]: target, updated_at: new Date().toISOString() }).eq('site_id', siteId).eq('id', id)
  const { data, error } = await (source === null ? update.is(field, null) : update.eq(field, source)).select('id').single()
  if (error || !data) throw new Error('Task changed or is no longer editable')
  revalidatePath('/control-center')
  revalidatePath(`/control-center/${id}`)
}