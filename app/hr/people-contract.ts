import { z } from 'zod'

export const uuid = z.string().uuid()
export const scopeSchema = z.object({ actor: uuid, site: uuid }).strict()
export type Scope = z.infer<typeof scopeSchema>
export const pageSize = 20
export const paging = z.number().int().min(0).max(2000000)
export const text = z.string().trim().max(160)
export const name = text.min(1)
const reason = z.string().trim().min(1).max(500)
export const rosterRow = z.object({ name, email: z.string().trim().email().max(254).toLowerCase().nullable(), branch: uuid.nullable() }).strict()
export type RosterRow = z.infer<typeof rosterRow>
export const directoryRow = z.object({ id: uuid, display_name: name, location_id: uuid.nullable(), job_title: text.nullable(), department: text.nullable(), employee_number: text.nullable(), manager_id: uuid.nullable(), needs_reassignment: z.boolean() })
export type DirectoryRow = z.infer<typeof directoryRow>
export const orgDirectoryRow = directoryRow.extend({ employment_active: z.boolean() })
export const orgFilters = z.object({
  search: text,
  department: name.nullable(),
  status: z.enum(['active', 'terminated', 'all']),
}).strict()
export type OrgFilters = z.infer<typeof orgFilters>
export const branchRow = z.object({ id: uuid, name: z.string() })
export type Branch = z.infer<typeof branchRow>
export const state = z.enum(['pending','active','rejected','deactivated'])
export const enrollment = z.object({ id: uuid, display_name: name, enrollment_state: state, pending_reason: z.string().nullable(), request_channel: z.string().nullable(), employment_active: z.boolean(), last_employment_day: z.string().date().nullable(), location_id: uuid.nullable(), requested_location_id: uuid.nullable(), user_id: uuid.nullable() })
export const change = z.discriminatedUnion('kind', [
  z.object({ kind:z.literal('directory'), employee:uuid, name, number:text, title:text, department:text }).strict(),
  z.object({ kind:z.literal('manager'), employee:uuid, manager:uuid.nullable(), date:z.string().date(), reason }).strict(),
  z.object({ kind:z.literal('decision'), employee:uuid, decision:z.enum(['active','verify','rejected','deactivated']), branch:uuid.nullable(), reason }).strict(),
  z.object({ kind:z.literal('terminate'), employee:uuid, lastDay:z.string().date(), reason }).strict(),
  z.object({ kind:z.literal('branch'), employee:uuid, branch:uuid, add:z.boolean() }).strict(),
  z.object({ kind:z.literal('domain'), domain:z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/), branch:uuid, enabled:z.boolean() }).strict(),
  z.object({ kind:z.literal('capacity'), additional:z.number().int().min(0).max(1000000) }).strict(),
])
export type Change = z.infer<typeof change>
const count = z.number().int().nonnegative()
export const capacitySchema = z.object({ included:count, active:count, additional:count, authorizedAdditional:count })
