import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { contractFields, contractSchedule, uuid, validSchedule } from '@/lib/payroll/contracts'
import type { PayrollContext } from './access'

export const templatePageSize = 50
const fields = contractFields.shape
const templatePage = z.array(contractSchedule.extend({
  id: uuid, label: z.string(), contract_type: fields.type,
  daily: fields.daily, weekly: fields.weekly, daily_cap: fields.daily_cap, weekly_cap: fields.weekly_cap,
  multiplier: fields.multiplier, withholding_pct: fields.withholding, contribution_pct: fields.contribution,
}).refine(validSchedule)).max(templatePageSize)
export type ContractTemplate = z.infer<typeof templatePage>[number]

const assignment = contractFields.pick({ starts: true, ends: true, rate: true, reason: true })
  .extend({ template: uuid, employee: uuid }).refine(({ starts, ends }) => !ends || starts <= ends)

export function useContractTemplates(context: PayrollContext, page: number) {
  return useSWR(context.demo ? null : ['pay-templates', context.actor, context.site, page], async () => {
    const result = await createClient().rpc('payroll_templates', { p_site: context.site, p_offset: page * templatePageSize })
    if (result.error) throw new Error('Unavailable')
    return templatePage.parse(result.data)
  }, { keepPreviousData: false })
}

export async function assignContractTemplate(context: PayrollContext, employee: FormDataEntryValue | null, form: FormData) {
  if (context.demo) throw new Error('Demo is read-only')
  const values = assignment.parse({
    template: form.get('template'), employee, starts: form.get('starts'), ends: form.get('ends') || null,
    rate: Number(form.get('rate')), reason: form.get('reason'),
  })
  const result = await createClient().rpc('payroll_template_assign', {
    p_site: context.site, p_template: values.template, p_employee: values.employee, p_starts: values.starts,
    p_ends: values.ends, p_rate: values.rate, p_reason: values.reason,
  })
  if (result.error || !uuid.safeParse(result.data).success) throw new Error('Unavailable')
}