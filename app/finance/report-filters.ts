import type { AccountingAccount, AccountType } from '@/app/types'
import type { FinanceReportTab, ReportAmounts } from './report-types'

export type FinanceReportFilters = { codes: string[]; types: AccountType[] }

export const emptyFinanceReportFilters: FinanceReportFilters = { codes: [], types: [] }
export const financeAccountTypes: AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense']

export function reportAccountTypes(tab: FinanceReportTab) {
  return tab === 'pnl' ? financeAccountTypes.filter(type => type === 'income' || type === 'expense') : financeAccountTypes
}

export function filterReportAmounts(amounts: ReportAmounts, accounts: Record<string, AccountingAccount>, filters: FinanceReportFilters): ReportAmounts {
  if (!filters.codes.length && !filters.types.length) return amounts
  const codes = new Set(filters.codes)
  const types = new Set(filters.types)
  return Object.fromEntries(Object.entries(amounts).filter(([code]) => codes.has(code) || types.has(accounts[code].type)))
}