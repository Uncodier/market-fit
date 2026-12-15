'use server'

import { requireAccountingAccess } from '@/app/accounting/access'
import { readAllAccountingRows } from '@/app/accounting/paging'
import { accountingDateRange } from '@/app/accounting/dates'
import { reportCurrency } from './report-currency'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import type { ReportAmounts } from './report-types'
import { INVALID_JOURNAL_MESSAGE, UNKNOWN_CURRENCY_MESSAGE } from './report-errors'

type ReportLine = { account_code: string; debit: number | string; credit: number | string }
type AccountingClient = Awaited<ReturnType<typeof requireAccountingAccess>>

async function resolveCurrency(supabase: AccountingClient, siteId: string, requested?: string) {
  if (requested !== undefined) {
    const currency = reportCurrency(requested)
    if (!currency) throw new Error('Select a valid report currency')
    return currency
  }
  const demo = supabase._isDemo && getWorkforceDemo(siteId)
  if (demo) return demo.currency
  const { data, error } = await supabase.from('settings').select('currency')
    .eq('site_id', siteId).maybeSingle()
  if (error) throw new Error('Could not load the site accounting currency')
  const currency = reportCurrency(data?.currency)
  if (!currency) throw new Error('Select a report currency or configure the site currency')
  return currency
}

function aggregate(lines: ReportLine[]): ReportAmounts {
  const amounts = new Map<string, { debit: number; credit: number }>()
  for (const line of lines) {
    const debit = Number(line.debit)
    const credit = Number(line.credit)
    if (!line.account_code || line.debit == null || line.credit == null ||
      !Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      throw new Error('The report contains invalid journal amounts')
    }
    const previous = amounts.get(line.account_code) ?? { debit: 0, credit: 0 }
    const debitCents = Math.round(debit * 100)
    const creditCents = Math.round(credit * 100)
    if (Math.abs(debitCents - debit * 100) > 0.0001 || Math.abs(creditCents - credit * 100) > 0.0001) {
      throw new Error('The report contains fractional-cent journal amounts requiring review')
    }
    const total = { debit: previous.debit + debitCents, credit: previous.credit + creditCents }
    if (!Number.isSafeInteger(total.debit) || !Number.isSafeInteger(total.credit)) {
      throw new Error('The report totals exceed supported amounts')
    }
    amounts.set(line.account_code, total)
  }
  return Object.fromEntries([...amounts].map(([code, amount]) => [code, { debit: amount.debit / 100, credit: amount.credit / 100 }]))
}

const REPORT_SELECT = 'id, account_code, debit, credit, journal_entries!inner(entry_date, source_type, status, site_id, currency)'

async function snapshot(supabase: AccountingClient, siteId: string, from: string | null, to: string, currency: string, includeOpening: boolean, source?: 'payroll') {
  if (source !== undefined && source !== 'payroll') throw new Error('Invalid accounting report source')
  if (supabase._isDemo) {
    const lines = await readAllAccountingRows<ReportLine>(() => {
      let query = supabase.from('journal_lines').select(REPORT_SELECT, { count: 'exact' })
        .eq('journal_entries.site_id', siteId).eq('journal_entries.currency', currency)
        .eq('journal_entries.status', 'posted').lt('journal_entries.entry_date', to)
      if (from) query = query.gte('journal_entries.entry_date', from)
      if (!includeOpening) query = query.neq('journal_entries.source_type', 'opening')
      if (source) query = query.eq('journal_entries.source_type', source)
      return query.order('id', { ascending: true })
    })
    return aggregate(lines)
  }
  const { data, error } = await supabase.rpc('accounting_report_snapshot', {
    p_site_id: siteId, p_from: from, p_to_exclusive: to, p_currency: currency, p_include_opening: includeOpening,
    ...(source && { p_source_type: source }),
  })
  if (error?.message === 'ACCOUNTING_UNKNOWN_CURRENCY') throw new Error(UNKNOWN_CURRENCY_MESSAGE)
  if (error?.message === 'ACCOUNTING_INVALID_JOURNAL') throw new Error(INVALID_JOURNAL_MESSAGE)
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unable to load a consistent accounting report')
  return aggregate(Object.entries(data).map(([account_code, amount]) => ({ account_code, ...(amount as { debit: number; credit: number }) })))
}

export async function getPnLReport(siteId: string, fromDate: string, toDate: string, currency?: string, source?: 'payroll'): Promise<ReportAmounts> {
  const supabase = await requireAccountingAccess(siteId, 'select')
  const period = accountingDateRange(fromDate, toDate)
  const selectedCurrency = await resolveCurrency(supabase, siteId, currency)
  return snapshot(supabase, siteId, period.from, period.toExclusive, selectedCurrency, false, source)
}

export async function getBalanceSheetReport(siteId: string, asOfDate: string, currency?: string, source?: 'payroll'): Promise<ReportAmounts> {
  const supabase = await requireAccountingAccess(siteId, 'select')
  const period = accountingDateRange(asOfDate, asOfDate)
  const selectedCurrency = await resolveCurrency(supabase, siteId, currency)
  return snapshot(supabase, siteId, null, period.toExclusive, selectedCurrency, true, source)
}
