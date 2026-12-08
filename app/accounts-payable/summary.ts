import {
  filterReceivables, receivableStatus, receivableTotals,
  type ReceivableAccount, type ReceivableBalance, type ReceivableFilter,
  type ReceivableOrderFilter, type ReceivableSort,
} from "@/app/accounts-receivable/summary"
import { isDateOnly } from "@/lib/finance/due-date"

export { localToday } from "@/app/accounts-receivable/summary"
export type PayableBalance = ReceivableBalance
export type PayableFilter = ReceivableFilter
export type PayableOrderFilter = ReceivableOrderFilter
export type PayableSort = ReceivableSort

export interface PayableInvoice {
  id: string
  site_id: string
  vendor_company_id: string | null
  title: string
  amount_due: number | string
  currency: string | null
  status: string
  purchase_date: string | null
  due_date: string | null
  created_at: string
  updated_at: string | null
  vendor: { id: string; name: string; email: string | null } | null
}

// A cost or an accounting status is not a balance: only explicitly payable transactions qualify.
export interface PayableExpense {
  id: string
  site_id: string
  payable_vendor_company_id: string | null
  vendor: PayableInvoice["vendor"]
  payable_amount_due: number | string | null
  currency: string | null
  payable_due_date: string | null
  description: string | null
  date: string | null
  created_at: string
  updated_at: string | null
}

export interface PayableObligation {
  source: "bill" | "expense"
  id: string
  title: string
  currency: string
  amountDue: number
  dueDate: string | null
  href: string
}

export interface PayableAccount extends Omit<ReceivableAccount, "leadId"> {
  vendorId: string
  bills: { id: string; title: string }[]
  obligations?: PayableObligation[]
}

function asReceivable(account: PayableAccount): ReceivableAccount {
  return { ...account, leadId: account.vendorId }
}

function visibleBalance(row: PayableInvoice | PayableExpense, siteId: string, vendorId: string | null, amount: number) {
  return row.site_id === siteId && !!row.vendor && row.vendor.id === vendorId && Number.isFinite(amount) && amount > 0
}

export function isPayableBill(bill: PayableInvoice, siteId: string, scope: PayableOrderFilter) {
  return visibleBalance(bill, siteId, bill.vendor_company_id, Number(bill.amount_due)) && (scope === "cancelled" ? bill.status === "cancelled" :
    bill.status === "pending" || bill.status === "completed")
}

export function consolidatePayables(invoices: PayableInvoice[], siteId: string,
  orderFilter: PayableOrderFilter = "active", expenses: PayableExpense[] = []): PayableAccount[] {
  const accounts = new Map<string, PayableAccount & { obligations: PayableObligation[] }>()
  const seen = new Set<string>()

  function add(source: PayableObligation["source"], row: PayableInvoice | PayableExpense,
    title: string, date: string | null, due: string | null, amount: number) {
    const { id, created_at: created, updated_at: updated } = row
    const key = `${source}:${id}` // Each source currently owns one balance line per record, within this site.
    if (!row.vendor || seen.has(key)) return
    seen.add(key)
    const currency = row.currency && /^[A-Z]{3}$/.test(row.currency) ? row.currency : "Unknown"
    const dueDate = isDateOnly(due) ? due : null
    const account: PayableAccount & { obligations: PayableObligation[] } = accounts.get(row.vendor.id) ?? {
      vendorId: row.vendor.id, name: row.vendor.name || "Unknown supplier", email: row.vendor.email,
      phone: null, invoiceCount: 0, balances: [], earliestDueDate: null, oldestInvoiceDate: null,
      createdAt: created, updatedAt: updated || created, bills: [], obligations: [],
    }
    const balance = account.balances.find(item => item.currency === currency)
    if (balance) balance.amount += amount
    else account.balances.push({ currency, amount })
    account.invoiceCount += 1
    if (dueDate && (!account.earliestDueDate || dueDate < account.earliestDueDate)) account.earliestDueDate = dueDate
    const day = date?.slice(0, 10)
    if (isDateOnly(day) && (!account.oldestInvoiceDate || day < account.oldestInvoiceDate)) account.oldestInvoiceDate = day
    if (created > account.createdAt) account.createdAt = created
    if ((updated || created) > account.updatedAt) account.updatedAt = updated || created
    if (source === "bill") account.bills.push({ id, title })
    const path = source === "bill" ? "/bills/" : "/transactions/"
    account.obligations.push({ source, id, title, amountDue: amount, currency, dueDate, href: path + encodeURIComponent(id) })
    accounts.set(row.vendor.id, account)
  }

  for (const bill of invoices) {
    if (isPayableBill(bill, siteId, orderFilter)) {
      add("bill", bill, bill.title, bill.purchase_date, bill.due_date, Number(bill.amount_due))
    }
  }
  if (orderFilter === "active") for (const expense of expenses) {
    const amount = Number(expense.payable_amount_due)
    if (visibleBalance(expense, siteId, expense.payable_vendor_company_id, amount)) {
      add("expense", expense, expense.description || "Expense", expense.date, expense.payable_due_date, amount)
    }
  }
  return Array.from(accounts.values())
}

export function payableStatus(account: PayableAccount, today: string) {
  return receivableStatus(asReceivable(account), today)
}

export function payableTotals(accounts: PayableAccount[]): PayableBalance[] {
  return receivableTotals(accounts.map(asReceivable))
}

export function filterPayables(accounts: PayableAccount[], filter: PayableFilter,
  query: string, sort: PayableSort, today: string): PayableAccount[] {
  const byId = new Map(accounts.map(account => [account.vendorId, account]))
  return filterReceivables(accounts.map(asReceivable), filter, query, sort, today)
    .map(account => byId.get(account.leadId)!)
}