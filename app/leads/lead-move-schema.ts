import { z } from 'zod'
import { LEAD_LANGUAGES } from './languages'

const row = z.object({ id: z.string().uuid(), site_id: z.string().uuid() })
export const leadMoveSchema = z.union([
  row.extend({ company_id: z.string().uuid() }).strict(),
  row.extend({ segment_id: z.string().uuid().nullable() }).strict(),
  row.extend({ language: z.string().refine(code => Object.hasOwn(LEAD_LANGUAGES, code)).nullable() }).strict(),
  row.extend({ origin: z.string().min(1).max(80).nullable() }).strict(),
])