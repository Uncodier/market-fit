import { z } from 'zod'

export const uuid = z.string().uuid()
export const instant = z.string().datetime({ offset: true })
export const action = z.enum(['in', 'out'])
export const latitude = z.number().finite().min(-90).max(90)
export const longitude = z.number().finite().min(-180).max(180)
export const version = z.number().int().positive()
export const reason = z.string().trim().min(1).max(500)
export const zone = z.string().trim().min(1).max(100)
export const site = z.object({ siteId: uuid }).strict()
export const branch = site.extend({ locationId: uuid })
export const sign = z.object({ token: uuid, locationId: uuid, version })
export const scan = branch.extend({ branchName: z.string(), timeZone: zone, radiusMeters: z.number().positive(),
  maxAccuracyMeters: z.number().positive(), eligible: z.boolean(), nextAction: action.nullable(), version,
  entryRule: z.enum(['assigned','base']).optional(), exitRule: z.enum(['same','rotating','remote']).optional(),
  ruleId: uuid.nullable().optional(), previousId: uuid.nullable().optional() })
export const receipt = branch.extend({ id: uuid, employeeId: uuid, action, recordedAt: instant, timeZone: zone,
  status: z.literal('confirmed'), version: version.nullable(), channel: z.enum(['static_web','remote_web','manual']).optional(),
  presenceResult: z.enum(['within_radius','remote_authorized','not_collected']).optional(), ruleId: uuid.nullable().optional(),
  openingId: uuid.nullable().optional(), scanLocationId: uuid.nullable().optional(), scanVersion: version.nullable().optional() })
export const correction = branch.extend({ id: uuid, employeeId: uuid, punchId: uuid.nullable(), action, originalAt: instant.nullable(),
  proposedAt: instant, reason, requestedAt: instant, status: z.enum(['pending', 'approved', 'rejected', 'pending_adjustment']),
  reviewReason: reason.nullable(), reviewedAt: instant.nullable() })

export type AttendanceScan = z.infer<typeof scan>
export type AttendanceReceipt = z.infer<typeof receipt>
export type AttendanceCorrection = z.infer<typeof correction>