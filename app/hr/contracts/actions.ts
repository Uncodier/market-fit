'use server'

import { createClient } from '@/lib/supabase/server'
import { scope, uuid } from '@/lib/payroll/contracts'
import { contractList, contractPageSize, contractRead, contractsQuery, terms } from './model'

async function call(context: unknown, name: string, params: Record<string, unknown>) {
  const { site, actor } = scope.parse(context)
  const db = await createClient(true)
  const { data: { user }, error: authError } = await db.auth.getUser()
  if (authError || user?.id !== actor || user.is_anonymous) throw new Error('Contracts unavailable')
  const { data, error } = await db.rpc(name, { p_site: site, ...params })
  if (error) throw new Error('Contract operation unavailable')
  return data
}

export async function listContracts(context: unknown, query: unknown) {
  const { search, status, page } = contractsQuery.parse(query)
  return contractList.parse(await call(context, 'hr_contracts', {
    p_search: search, p_status: status, p_offset: (page - 1) * contractPageSize,
  }))
}

export async function readContract(context: unknown, id: unknown) {
  const result = contractRead.parse(await call(context, 'hr_contracts', {
    p_search: '', p_status: 'all', p_offset: 0, p_contract: uuid.parse(id),
  }))
  return { contract: result.rows[0] ?? null, currency: result.currency }
}

function rpcTerms(input: unknown) {
  return Object.fromEntries(Object.entries(terms.parse(input)).map(([key, value]) => [`p_${key}`, value]))
}

export async function createContract(context: unknown, employee: unknown, input: unknown) {
  return uuid.parse(await call(context, 'payroll_assign', { ...rpcTerms(input), p_employee: uuid.parse(employee) }))
}

export async function reviseContract(context: unknown, id: unknown, input: unknown) {
  return uuid.parse(await call(context, 'hr_revise_contract', { ...rpcTerms(input), p_contract: uuid.parse(id) }))
}