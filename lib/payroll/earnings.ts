import { z } from 'zod'
import { isDateOnly } from '@/lib/finance/due-date'

export const earning = z.object({
  id: z.string().uuid(), kind: z.enum(['bonus', 'commission']), day: z.string().refine(isDateOnly),
  description: z.string().trim().min(1).max(160), amount: z.number().positive().max(10000000).multipleOf(0.01),
}).strict()
export const earningInput = earning.omit({ id: true }).extend({ request: z.string().uuid() }).strict()