import { z } from 'zod'
import { JOURNEY_STAGES } from '@/app/leads/types'

export type TaskMoveField = 'stage' | 'type' | 'lead_id' | 'assignee'

// Limit type changes to the choices offered by the Control Center task details form.
const types = new Set(['website_visit', 'demo', 'meeting', 'email', 'call', 'quote', 'contract', 'payment', 'referral', 'feedback'])
const stages = new Set(JOURNEY_STAGES.map(stage => stage.id))
const uuid = z.string().uuid()

export function taskMoveValue(field: TaskMoveField, value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  switch (field) {
    case 'stage': return stages.has(value) ? value : undefined
    case 'type': return types.has(value) ? value : undefined
    case 'lead_id': case 'assignee': return uuid.safeParse(value).success ? value : undefined
  }
}

export function canClearTaskField(field: TaskMoveField) {
  return field === 'lead_id' || field === 'assignee'
}