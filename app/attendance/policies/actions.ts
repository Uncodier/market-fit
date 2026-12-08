'use server'

import { createClient } from '@/lib/supabase/server'
import { z } from 'zod'
import { receipt, site, uuid } from '../clock-contract'
import { availability, rule, scope } from './contracts'

async function rpc<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>) {
  const db = await createClient(true)
  const { data: { user }, error: unauthorized } = await db.auth.getUser()
  if (!user || unauthorized) throw new Error('Sign in required.')
  const { data, error } = await db.rpc(name, args)
  const parsed = schema.safeParse(data)
  if (error || !parsed.success) throw new Error('Attendance request unavailable.')
  return parsed.data
}

export async function getWorkforceRule(input: unknown) {
  const v = scope.parse(input)
  return rpc('attendance_workforce_rule', { p_site: v.siteId, p_branch: v.branchId, p_department: v.department }, rule)
}

export async function saveWorkforceRule(input: unknown) {
  const v = scope.merge(rule).strict().parse(input)
  if ((v.entry === null) !== (v.exit === null) || (v.branchId && v.department)) throw new Error('Invalid rule.')
  return rpc('attendance_set_workforce_rule', { p_site: v.siteId, p_branch: v.branchId, p_department: v.department,
    p_entry: v.entry, p_exit: v.exit, p_previous: v.id }, rule)
}

export async function getRemoteStatus(input: unknown) {
  const v = site.parse(input)
  return rpc('attendance_remote_status', { p_site: v.siteId }, availability)
}

export async function confirmRemoteCheckout(input: unknown) {
  const v = site.extend({ openingId: uuid, ruleId: uuid, requestId: uuid }).parse(input)
  return rpc('attendance_remote_checkout', { p_site: v.siteId, p_opening: v.openingId, p_rule: v.ruleId, p_request: v.requestId },
    receipt.extend({ action: z.literal('out'), channel: z.literal('remote_web'), presenceResult: z.literal('remote_authorized') }))
}
