import { z } from 'zod'
import { uuid } from '../clock-contract'

export const entry = z.enum(['assigned', 'base'])
export const exit = z.enum(['same', 'rotating', 'remote'])
export const scope = z.object({ siteId: uuid, branchId: uuid.nullable(), department: z.string().trim().min(1).max(160).nullable() }).strict()
export const rule = z.object({ id: uuid.nullable(), entry: entry.nullable(), exit: exit.nullable() })
export const availability = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false) }),
  z.object({ available: z.literal(true), openingId: uuid, ruleId: uuid, branchName: z.string(), timeZone: z.string() }),
])
