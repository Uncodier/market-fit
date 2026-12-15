'use server'

import { z } from 'zod'
import { correction, instant, reason, site, uuid, zone } from './clock-contract'
import { call, invalid } from './clock-rpc'

const cursor = z.object({ requestedAt: instant, id: uuid }).strict()
const filters = site.extend({ locationId: uuid.nullable(), status: correction.shape.status.nullable(), cursor: cursor.nullable() })
const item = correction.extend({ displayName: z.string(), employeeNumber: z.string().nullable(), branchName: z.string(), timeZone: zone, canReview: z.boolean() })
export type QueueCursor = z.infer<typeof cursor>
export type QueueItem = z.infer<typeof item>

const adminRequest = site.extend({ punchId: uuid, proposedAt: instant, reason, requestId: uuid })
  .refine(value => Date.parse(value.proposedAt) <= Date.now())

export async function requestAdminAttendanceCorrection(input: unknown) {
  const parsed = adminRequest.safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call('attendance_request_admin_correction', { p_site: v.siteId, p_punch: v.punchId,
    p_proposed: v.proposedAt, p_reason: v.reason, p_request: v.requestId }, correction, 'Unable to submit this correction.')
}

export async function listCorrectionQueue(input: unknown) {
  const parsed = filters.safeParse(input)
  if (!parsed.success) return invalid
  const { siteId, locationId, status, cursor: before } = parsed.data
  const result = await call('attendance_correction_queue', { p_site: siteId, p_location: locationId, p_status: status,
    p_before_at: before?.requestedAt ?? null, p_before_id: before?.id ?? null }, item.array().max(26), 'Unable to load correction requests.')
  if (!result.data) return { data: null, error: result.error }
  const rows = result.data.slice(0, 25)
  const last = rows[rows.length - 1]
  return { data: { rows, next: result.data.length > rows.length ? { id: last.id, requestedAt: last.requestedAt } : null }, error: null }
}
