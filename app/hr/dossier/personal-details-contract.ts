import { z } from 'zod'
import { isDateOnly } from '@/lib/finance/due-date'

export const personalDetails = z.object({
  email: z.string().trim().email().max(254).nullable(),
  phone: z.string().trim().min(1).max(40).nullable(),
  birth_date: z.string().refine(isDateOnly).nullable(),
  address: z.string().trim().min(1).max(500).nullable(),
  emergency_name: z.string().trim().min(1).max(160).nullable(),
  emergency_phone: z.string().trim().min(1).max(40).nullable(),
}).strict()
export const personalDetailsResult = z.object({ details: personalDetails.partial(), canEdit: z.boolean() })
export type PersonalDetails = z.infer<typeof personalDetails>