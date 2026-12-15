import { DEFAULT_CHART } from "@/app/accounting/default-chart"
import { demoPayrollAccounts, demoPayrollMapping as accounts, demoPayrollPaymentReference } from "@/app/payroll/demo-accounts"
import { getWorkforceDemo, type WorkforceDemo } from "./workforce"

const EXCLUDED_SALE_STATUSES = new Set(["cancelled", "refunded"])

const EXPENSE_KEY_ALIASES: Record<string, string> = {
  freelance: "freelancers",
  freelancer: "freelancers",
  ads: "advertising",
  ad: "advertising",
  promo: "promotions",
  salary: "salaries",
  ops: "operating",
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// The demo query builder compares timestamps lexically against UTC range bounds.
function journalTimestamp(value: string) {
  return new Date(value).toISOString()
}

function isRecognizedSale(sale: { status?: string | null }) {
  const status = (sale?.status || "").toLowerCase()
  if (!status || EXCLUDED_SALE_STATUSES.has(status)) return false
  return status === "completed" || status === "pending"
}

function paidOnSale(sale: any): number {
  const total = Number(sale.amount) || 0
  if (sale.amount_due != null && sale.amount_due !== "") {
    return Math.max(0, total - Number(sale.amount_due))
  }
  const fromPayments = (sale.payments || []).reduce(
    (sum: number, payment: { amount?: number }) => sum + (Number(payment?.amount) || 0),
    0
  )
  if (fromPayments > 0) return fromPayments
  return (sale.status || "").toLowerCase() === "completed" ? total : 0
}

function expenseAccountCode(category: string | null | undefined, keyToCode: Map<string, string>) {
  const raw = (category || "other").toLowerCase()
  const key = EXPENSE_KEY_ALIASES[raw] || raw
  return keyToCode.get(key) || keyToCode.get("other") || "5900"
}

function makeChart(siteId: string, includePayroll: boolean) {
  const now = new Date().toISOString()
  const additions = includePayroll ? demoPayrollAccounts.filter(row => !DEFAULT_CHART.some(a => a.code === row.code)) : []
  return DEFAULT_CHART.concat(additions.map(row => ({ ...row, system: false }))).map((account) => ({
    id: `acct-${siteId}-${account.code}`,
    site_id: siteId,
    code: account.code,
    key: account.key || null,
    type: account.type,
    label: account.label,
    system: account.system,
    active: true,
    created_at: now,
    updated_at: now,
  }))
}

function pushLines(
  lines: any[],
  entryId: string,
  siteId: string,
  dims: Record<string, unknown>,
  accountCode: string,
  debit: number,
  credit: number
) {
  if (debit <= 0 && credit <= 0) return
  lines.push({
    id: `jl-${entryId}-${accountCode}-${debit > 0 ? "d" : "c"}`,
    entry_id: entryId,
    site_id: siteId,
    account_code: accountCode,
    debit,
    credit,
    location_id: dims.location_id || null,
    lead_id: dims.lead_id || null,
    campaign_id: dims.campaign_id || null,
    segment_id: dims.segment_id || null,
    catalog_item_id: dims.catalog_item_id || null,
    catalog_category_id: dims.catalog_category_id || null,
    company_id: dims.company_id || null,
  })
}

function postSale(sale: any, entries: any[], lines: any[]) {
  if (!isRecognizedSale(sale)) return
  const total = round2(Number(sale.amount) || 0)
  if (total <= 0) return

  const paid = round2(Math.min(total, paidOnSale(sale)))
  const due = round2(Math.max(0, total - paid))
  const entryId = `je-sale-${sale.id}`
  const dims = {
    location_id: sale.location_id || null,
    lead_id: sale.lead_id || null,
    campaign_id: sale.campaign_id || null,
    segment_id: sale.segment_id || null,
    company_id: sale.company_id || null,
  }

  entries.push({
    id: entryId,
    site_id: sale.site_id,
    entry_date: journalTimestamp(sale.sale_date || sale.created_at),
    memo: sale.product_name || sale.title || `Sale ${sale.id}`,
    source_type: "sale",
    status: "posted",
    source_id: sale.id,
    idempotency_key: `sale:${sale.id}`,
    source_hash: `demo-sale-${sale.id}-${total}`,
    currency: sale.currency || "USD",
    created_at: sale.created_at || new Date().toISOString(),
  })

  pushLines(lines, entryId, sale.site_id, dims, "1000", paid, 0)
  pushLines(lines, entryId, sale.site_id, dims, "1100", due, 0)
  pushLines(lines, entryId, sale.site_id, dims, "4000", 0, total)
}

function postExpense(tx: any, entries: any[], lines: any[], keyToCode: Map<string, string>) {
  const amount = round2(Number(tx.amount) || 0)
  if (amount <= 0) return

  const entryId = `je-exp-${tx.id}`
  const dims = {
    location_id: tx.location_id || null,
    lead_id: tx.lead_id || null,
    campaign_id: tx.campaign_id || null,
    segment_id: tx.segment_id || null,
    catalog_item_id: tx.catalog_item_id || null,
    catalog_category_id: tx.catalog_category_id || null,
    company_id: tx.company_id || null,
  }

  entries.push({
    id: entryId,
    site_id: tx.site_id,
    entry_date: journalTimestamp(tx.date || tx.created_at),
    memo: tx.description || tx.category || `Expense ${tx.id}`,
    source_type: "expense",
    status: "posted",
    source_id: tx.id,
    idempotency_key: `expense:${tx.id}`,
    source_hash: `demo-exp-${tx.id}-${amount}`,
    currency: tx.currency || "USD",
    created_at: tx.created_at || new Date().toISOString(),
  })

  pushLines(lines, entryId, tx.site_id, dims, expenseAccountCode(tx.category, keyToCode), amount, 0)
  pushLines(lines, entryId, tx.site_id, dims, "1000", 0, amount)
}

function postPayroll(demo: WorkforceDemo, entries: any[], lines: any[]) {
  const { siteId, closedRunId, closedEnd, paidOn, closed, currency } = demo
  function post(key: string, date: string, memo: string, amounts: [string, number, number][]) {
    const id = `je-payroll-${closedRunId}-${key}`
    const at = `${date}T00:00:00.000Z`
    entries.push({ id, site_id: siteId, source_type: 'payroll', source_id: closedRunId, status: 'posted',
      entry_date: at, created_at: at, currency, memo, idempotency_key: `payroll:${closedRunId}:${key}`,
      source_hash: `demo-${id}` })
    for (const [code, debit, credit] of amounts) pushLines(lines, id, siteId, {}, code, debit, credit)
  }
  post('accrual', closedEnd, 'Payroll accrual', [
    [accounts.gross, closed.gross, 0], [accounts.employer, closed.contribution, 0],
    [accounts.wages, 0, closed.net], [accounts.withholding, 0, closed.withholding], [accounts.contribution, 0, closed.contribution],
  ])
  post(`settlement-${paidOn}`, paidOn, `Payroll settlement · ${demoPayrollPaymentReference(paidOn)}`, [
    [accounts.wages, closed.paidWages, 0], [accounts.cash, 0, closed.paidWages],
  ])
}

export function attachDemoAccounting(data: Record<string, any>, now = new Date()): Record<string, any> {
  const siteId = data.sites?.[0]?.id
  if (!siteId) return data

  const demo = getWorkforceDemo(siteId, now)
  const chart = makeChart(siteId, !!demo)
  const keyToCode = new Map<string, string>()
  for (const account of chart) {
    if (account.key) keyToCode.set(account.key, account.code)
  }

  const entries: any[] = []
  const lines: any[] = []
  for (const sale of data.sales || []) postSale(sale, entries, lines)
  for (const tx of data.transactions || []) postExpense(tx, entries, lines, keyToCode)
  if (demo) postPayroll(demo, entries, lines)

  return {
    ...data,
    accounting_accounts: chart,
    journal_entries: entries,
    journal_lines: lines,
  }
}
