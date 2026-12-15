'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { adjustment, adjustmentPage, approvalDecision, approved, period, review, revision, selection } from './contract'

async function query<T>(name: string, params: Record<string, string | null>, schema: z.ZodType<T>, message: string): Promise<T> {
  const db = await createClient(true)
  const { data: auth, error: authError } = await db.auth.getUser()
  if (authError || !auth.user) throw new Error('Sign in required.')
  const { data, error } = await db.rpc(name, params)
  const parsed = schema.safeParse(data)
  if (error || !parsed.success) throw new Error(message)
  return parsed.data
}
const args = (v: z.infer<typeof selection>) => ({ p_site: v.siteId, p_employee: v.employeeId, p_location: v.locationId, p_day: v.day })
export async function reviewTimesheet(input: unknown) {
  return query('attendance_timesheet_review', args(selection.parse(input)), review, 'Unable to load time review.')
}
export async function approveTimesheet(input: unknown) {
  const v = selection.extend({ revision }).parse(input)
  return query('attendance_timesheet_approve', { ...args(v), p_revision: v.revision }, approvalDecision, 'Refresh and check time before approval.')
}
export async function listPendingAdjustments(input: unknown) {
  const { siteId, cursor } = adjustmentPage.parse(input)
  return query('attendance_pending_adjustments', { p_site: siteId, p_before: cursor?.before ?? null, p_id: cursor?.id ?? null },
    adjustment.array().max(21), 'Adjustment review unavailable.')
}
export async function exportTimesheets(input: unknown) {
  const v = period.parse(input)
  return query('attendance_timesheet_export', { p_site: v.siteId, p_from: v.from, p_through: v.through }, approved.array().max(5000), 'Export unavailable.')
}
