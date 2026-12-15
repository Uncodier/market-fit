import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import type { PayrollContext } from './access'

export const templatePageSize = 50
const templatePage = z.array(z.object({
  id: z.string().uuid(), label: z.string(), basis: z.string(), contract_type: z.string(),
  daily: z.number().nullable(), weekly: z.number().nullable(), daily_cap: z.number().nullable(), weekly_cap: z.number().nullable(),
  multiplier: z.number(), withholding_pct: z.number(), contribution_pct: z.number(),
}))

export function useContractTemplates(context: PayrollContext, page: number) {
  return useSWR(context.demo ? null : ['pay-templates', context.actor, context.site, page], async () => {
    const result = await createClient().rpc('payroll_templates', { p_site: context.site, p_offset: page * templatePageSize })
    if (result.error) throw new Error('Unavailable')
    return templatePage.parse(result.data)
  }, { keepPreviousData: false })
}

export async function assignContractTemplate(context: PayrollContext, employee: FormDataEntryValue | null, form: FormData) {
  if (context.demo) throw new Error('Demo is read-only')
  const template = z.string().uuid().parse(form.get('template'))
  const result = await createClient().rpc('payroll_template_assign', {
    p_site: context.site, p_template: template, p_employee: employee, p_starts: form.get('starts'),
    p_ends: form.get('ends') || null, p_rate: Number(form.get('rate')), p_reason: form.get('reason'),
  })
  if (result.error || !z.string().uuid().safeParse(result.data).success) throw new Error('Unavailable')
}