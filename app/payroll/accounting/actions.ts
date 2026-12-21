'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { date, scope, uuid } from '@/lib/payroll/contracts'

const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/)
const accounts = z.object({ gross: code, employer: code, wages: code, withholding: code, contribution: code, cash: code }).strict()
const links = z.object({ accrual: uuid.nullable(), settlements: z.array(uuid) }).strict()
const settings = z.object({ mapping: accounts.nullable(), lockedThrough: date.nullable() }).strict()

async function call(context: unknown, name: string, args: Record<string, unknown> = {}) {
  const { site, actor } = scope.parse(context)
  const db = await createClient(true)
  const { data: { user }, error: authError } = await db.auth.getUser()
  if (authError || !user || user.id !== actor || user.is_anonymous) throw new Error('Payroll accounting access required')
  // The RPC checks the current unrestricted owner and accounting permission under a site lock.
  const { data, error } = await db.rpc(name, { p_site: site, ...args })
  if (error) throw new Error('Payroll accounting operation unavailable')
  return data
}

export async function getPayrollAccounting(context: unknown) {
  return settings.parse(await call(context, 'payroll_accounting_settings'))
}

export async function configurePayrollAccounts(context: unknown, mapping: unknown) {
  await call(context, 'payroll_configure_accounts', { p_mapping: accounts.parse(mapping) })
}

export async function lockPayrollPeriod(context: unknown, through: unknown) {
  await call(context, 'payroll_lock_period', { p_through: date.parse(through) })
}

export async function postPayrollJournals(context: unknown, runId: unknown) {
  return links.parse(await call(context, 'payroll_post_journals', { p_run: uuid.parse(runId) }))
}

export async function getClosedPayrollRuns(context: unknown, offset: unknown) {
  const page = z.number().int().min(0).max(1000000).parse(offset)
  return z.array(z.object({ id:uuid, period:date, periodEnd:date.optional(), payDate:date.optional(), currency:z.string().regex(/^[A-Z]{3}$/), gross:z.number().nonnegative() }).strict())
    .parse(await call(context, 'payroll_accounting_runs', { p_offset:page }))
}
