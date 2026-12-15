import { buildExpenseJournalDrafts, type ExpenseSource } from '@/app/accounting/builders'

const codes = new Map([['software', '5300']])
const tx: ExpenseSource = { id: 'expense1', site_id: 'site', amount: 99.99, date: '2026-08-01', currency: 'EUR',
  category: 'software', company_id: 'vendor', payable_vendor_company_id: 'vendor', payable_amount_due: 99.99, payable_payments: [] }
const payment = { id: 'p1', date: '2026-09-17', currency: 'EUR', amount: 40.01 }
const build = (overrides: Partial<ExpenseSource> = {}) => buildExpenseJournalDrafts({ ...tx, ...overrides }, codes)

it('recognizes the full expense against the creditor, not cash, only when explicitly payable', () => {
  const [draft] = build()
  expect(draft.entry).toMatchObject({ entryDate: tx.date, currency: 'EUR', idempotencyKey: 'expense:expense1' })
  expect(draft.lines).toMatchObject([{ accountCode: '5300', debit: 99.99, credit: 0, companyId: 'vendor' },
    { accountCode: '2200', debit: 0, credit: 99.99, companyId: 'vendor' }])
  const ordinary = build({ payable_vendor_company_id: null, payable_amount_due: null, payable_payments: null })
  expect(ordinary).toHaveLength(1)
  expect(ordinary[0].lines[1]).toMatchObject({ accountCode: '1000', credit: 99.99 })
})

it('reconciles partial and final settlement on their own dates, with stable keys and hashes on retries', () => {
  const partial = build({ payable_amount_due: 59.98, payable_payments: [payment] })
  expect(partial[0]).toEqual(build()[0])
  expect(partial[1].lines).toMatchObject([{ accountCode: '1000', credit: 40.01, companyId: 'vendor' },
    { accountCode: '2200', debit: 40.01, companyId: 'vendor' }])
  const payments = [payment, { ...payment, id: 'p2', amount: 20, date: '2026-10-01' },
    { ...payment, id: 'p3', amount: 39.98, date: '2026-10-01' }]
  const settled = build({ payable_amount_due: 0, payable_payments: payments })
  expect(settled.slice(0, 2)).toEqual(partial)
  expect(settled.map(d => d.entry.idempotencyKey)).toEqual(['expense:expense1',
    'expense:expense1:payment:2026-09-17', 'expense:expense1:payment:2026-10-01'])
  expect(settled[2].entry).toMatchObject({ entryDate: '2026-10-01', currency: 'EUR' })
  expect(settled[2].lines).toMatchObject([{ accountCode: '1000', credit: 59.98 }, { accountCode: '2200', debit: 59.98 }])
  expect(build({ payable_amount_due: 0, payable_payments: [...payments].reverse() })).toEqual(settled)
})

it.each([
  { payable_amount_due: 50 },
  { payable_amount_due: 99.99, payable_payments: [payment] },
  { payable_amount_due: 59.98, payable_payments: [{ ...payment, date: '2026-07-10' }] },
  { payable_amount_due: 59.98, payable_payments: [{ ...payment, currency: 'USD' }] },
  { payable_amount_due: 19.97, payable_payments: [payment, payment] },
  { payable_amount_due: null }, { payable_payments: null }, { company_id: 'other' },
])('refuses to invent settlement journals for inconsistent evidence: %j', invalid => {
  expect(() => build(invalid)).toThrow()
})