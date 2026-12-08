'use server'

import { z } from 'zod'
import { call, invalid } from './clock-rpc'
import { action, branch, correction, instant, latitude, longitude, reason, receipt, scan, sign, site, uuid, version, zone } from './clock-contract'

export async function configureAttendanceSign(input: unknown) {
  const parsed = branch.extend({ latitude, longitude, timeZone: zone, radiusMeters: z.number().int().min(1).max(2000),
    maxAccuracyMeters: z.number().int().min(1).max(200) }).refine(v => v.maxAccuracyMeters <= v.radiusMeters).safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call('attendance_configure_sign', { p_site: v.siteId, p_location: v.locationId, p_lat: v.latitude, p_lon: v.longitude,
    p_radius: v.radiusMeters, p_accuracy: v.maxAccuracyMeters, p_zone: v.timeZone }, sign, 'Unable to configure this branch sign.')
}

export async function revokeAttendanceSign(input: unknown) {
  const v = branch.safeParse(input)
  if (!v.success) return invalid
  return call('attendance_revoke_sign', { p_site: v.data.siteId, p_location: v.data.locationId }, z.literal(true), 'Unable to revoke this sign.')
}

export async function getAttendanceSign(input: unknown) {
  const v = branch.safeParse(input)
  if (!v.success) return invalid
  const policy = z.discriminatedUnion('enabled', [z.object({ enabled: z.literal(false) }),
    sign.extend({ enabled: z.literal(true), latitude, longitude, radiusMeters: z.number().int().positive(),
      maxAccuracyMeters: z.number().int().positive(), timeZone: zone })])
  return call('attendance_get_sign', { p_site: v.data.siteId, p_location: v.data.locationId }, policy, 'Unable to read the branch sign.')
}

export async function scanAttendanceSign(input: unknown) {
  const v = z.object({ token: uuid }).strict().safeParse(input)
  if (!v.success) return invalid
  return call('attendance_resolve_scan', { p_token: v.data.token }, scan, 'Sign unavailable. Check the current branch sign.')
}

export async function punchAttendance(input: unknown) {
  const parsed = z.object({ token: uuid, version, requestId: uuid, action, latitude, longitude,
    accuracyMeters: z.number().finite().positive().max(200), capturedAt: instant,
    ruleId: uuid.nullable().optional(), previousId: uuid.nullable().optional() }).strict()
    .refine(v => (v.ruleId === undefined) === (v.previousId === undefined)).safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call(v.ruleId === undefined ? 'attendance_confirm_punch' : 'attendance_confirm_scoped', {
    ...(v.ruleId === undefined ? {} : { p_rule: v.ruleId, p_previous: v.previousId }), p_token: v.token, p_version: v.version, p_request: v.requestId, p_action: v.action,
    p_lat: v.latitude, p_lon: v.longitude, p_accuracy: v.accuracyMeters, p_captured: v.capturedAt }, receipt,
  'Punch not confirmed. Check your receipts, retry with a current sign and location, or request a correction.')
}

export async function getAttendanceReceipts(input: unknown) {
  const v = site.safeParse(input)
  if (!v.success) return invalid
  return call('attendance_my_receipts', { p_site: v.data.siteId }, receipt.array(), 'Unable to load personal receipts.')
}

export async function listAttendancePunches(input: unknown) {
  const v = site.extend({ locationId: uuid.nullish(), from: instant, to: instant }).safeParse(input)
  if (!v.success) return invalid
  return call('attendance_list_punches', { p_site: v.data.siteId, p_location: v.data.locationId ?? null, p_from: v.data.from,
    p_to: v.data.to }, receipt.array(), 'Unable to load punches. Check access and try a narrower date range.')
}

export async function requestAttendanceCorrection(input: unknown) {
  const parsed = branch.extend({ punchId: uuid.nullish(), requestId: uuid, action, proposedAt: instant, reason }).safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call('attendance_request_correction', { p_site: v.siteId, p_location: v.locationId, p_punch: v.punchId ?? null,
    p_action: v.action, p_proposed: v.proposedAt, p_reason: v.reason, p_request: v.requestId }, correction, 'Unable to submit this correction.')
}

export async function reviewAttendanceCorrection(input: unknown) {
  const parsed = site.extend({ correctionId: uuid, decision: z.enum(['approved', 'rejected']), reason }).safeParse(input)
  if (!parsed.success) return invalid
  const v = parsed.data
  return call('attendance_review_correction', { p_site: v.siteId, p_correction: v.correctionId, p_decision: v.decision,
    p_reason: v.reason }, correction.extend({ decisionOutcome: z.enum(['approved', 'rejected', 'pending_adjustment']).optional() }), 'Unable to review this correction.')
}

export async function listAttendanceCorrections(input: unknown) {
  const v = site.extend({ scope: z.enum(['personal', 'admin']) }).safeParse(input)
  if (!v.success) return invalid
  return call('attendance_list_corrections', { p_site: v.data.siteId, p_scope: v.data.scope }, correction.array(), 'Unable to load corrections.')
}