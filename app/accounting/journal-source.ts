import type { JournalSourceType } from '../types/finance'

const sourceLabels = {
  all: 'All', sale: 'Sale', purchase: 'Purchase', expense: 'Expense', payroll: 'Payroll', opening: 'Opening', manual: 'Manual',
} satisfies Record<JournalSourceType | 'all', string>

export const journalSourceFilters = Object.keys(sourceLabels) as (keyof typeof sourceLabels)[]

export function isJournalSourceFilter(value?: string | null): value is keyof typeof sourceLabels {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(sourceLabels, value)
}

export function journalSourceLabel(source: string | null | undefined, t: (key: string) => string) {
  return isJournalSourceFilter(source) ? t(`accounting.filter.${source}`) || sourceLabels[source] : source || '—'
}

export function journalSourceHref(entry: {
  source_type?: string | null
  source_id?: string | null
}): string | null {
  if (entry.source_type === 'payroll') return '/payroll/accounting'
  if (!entry.source_id) return null
  switch (entry.source_type) {
    case "sale":
      return `/sales/${entry.source_id}`
    case "expense":
      return `/transactions/${entry.source_id}`
    case "purchase":
      return `/bills/${entry.source_id}`
    default:
      return null
  }
}

export function journalSourceActionKey(sourceType?: string | null): {
  key: string
  fallback: string
} {
  switch (sourceType) {
    case "payroll":
      return { key: "accounting.openPayrollAccounting", fallback: "Open payroll accounting" }
    case "sale":
      return { key: "accounting.openSale", fallback: "Open sale" }
    case "expense":
      return { key: "accounting.openExpense", fallback: "Open expense" }
    case "purchase":
      return { key: "accounting.openBill", fallback: "Open bill" }
    default:
      return { key: "accounting.openSource", fallback: "Open source document" }
  }
}
