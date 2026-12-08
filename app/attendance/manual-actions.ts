'use server'

import { action, branch, instant, reason, uuid } from './clock-contract'
import { call, invalid } from './clock-rpc'

const manualPunch = branch.extend({ employeeId: uuid, action, recordedAt: instant, reason, requestId: uuid })
  .refine(input => Date.parse(input.recordedAt) <= Date.now())

export async function createManualAttendance(input: unknown) {
  const parsed = manualPunch.safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call('attendance_create_manual_punch', {
    p_site: v.siteId, p_employee: v.employeeId, p_location: v.locationId, p_action: v.action,
    p_at: v.recordedAt, p_reason: v.reason, p_request: v.requestId,
  }, uuid, 'Unable to create the manual attendance record.')
}