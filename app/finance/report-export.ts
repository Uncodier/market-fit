import type { AccountingAccount } from '@/app/types'
import type { FinanceReportTab, ReportAmounts } from './report-types'

type CsvCell = string | number

export function financeReportCsv({ tab, currency, amounts, accounts, source, filtered }: {
  tab: FinanceReportTab
  currency: string
  source?: 'payroll'
  filtered?: boolean
  amounts: ReportAmounts
  accounts: Record<string, AccountingAccount>
}): string {
  const rows: CsvCell[][] = [tab === 'pnl'
    ? ['Account Code', 'Account Name', 'Type', 'Currency', 'Balance']
    : ['Account Code', 'Account Name', 'Type', 'Currency', 'Debit', 'Credit', 'Balance']]
  let netIncomeCents = 0
  for (const [code, amount] of Object.entries(amounts).sort(([a], [b]) => a.localeCompare(b))) {
    const account = accounts[code]
    if (!account) throw new Error('A report account is missing')
    const balanceCents = Math.round(amount.debit * 100) - Math.round(amount.credit * 100)
    const balance = balanceCents / 100
    const earningsAccount = account.type === 'income' || account.type === 'expense'
    if (earningsAccount && tab !== 'tb') netIncomeCents -= balanceCents
    if (tab === 'pnl') {
      if (!earningsAccount) continue
      if (balance !== 0) rows.push([code, account.label, account.type, currency,
        account.type === 'income' ? -balance : balance])
    } else if (balance !== 0 && !(tab === 'bs' && earningsAccount)) {
      const displayBalance = ['liability', 'equity', 'income'].includes(account.type) ? -balance : balance
      rows.push([code, account.label, account.type, currency, Math.max(0, balance), Math.max(0, -balance), displayBalance])
    }
  }
  const netIncome = netIncomeCents / 100
  if (tab === 'pnl') rows.push(['', 'Net Income', '', currency, netIncome])
  if (tab === 'bs') rows.push(['', 'Retained Earnings (Net Income to Date)', 'equity', currency,
    Math.max(0, -netIncome), Math.max(0, netIncome), netIncome])
  return rows.map((row, i) => [
    ...row,
    ...(source ? [i === 0 ? 'Journal source' : source] : []),
    ...(filtered ? [i === 0 ? 'Report scope' : 'Selected accounts and categories'] : []),
  ].map(csvCell).join(',')).join('\r\n')
}

function csvCell(value: CsvCell): string {
  if (typeof value === 'number') return String(value)
  // Spreadsheet formula prefixes are escaped as text as well as CSV delimiters.
  const safe = /^[\t\r\n]|^\s*[=+\-@]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

export function downloadFinanceReport(csv: string, filename: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}