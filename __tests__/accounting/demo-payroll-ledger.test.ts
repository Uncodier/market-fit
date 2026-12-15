/** @jest-environment node */
import { createDemoMockClient } from '@/lib/demo-data/mock-client'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { demoPayrollObligations } from '@/lib/demo-data/payroll-obligations'
import { getPnLReport, getBalanceSheetReport } from '@/app/finance/reports'
import { listJournalEntries } from '@/app/accounting/entries'
import { getAllAccounts } from '@/app/accounting/chart'
import { requireAccountingAccess } from '@/app/accounting/access'

jest.mock('@/app/accounting/access', () => ({ requireAccountingAccess: jest.fn() }))
jest.mock('@/lib/supabase/server', () => ({}))

beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-01-05T00:00:00Z')) })
afterEach(() => { jest.useRealTimers() })

const total = (debit: number, credit: number) => ({ debit, credit })
it.each([['demo-saas-en-123','USD'], ['demo-ecom-es-456','EUR'], ['demo-habituall','MXN']])(
  '%s: reports and AP reconcile to the two posted journals across a UTC year boundary', async (siteId, currency) => {
    const demo = getWorkforceDemo(siteId)!
    const db = createDemoMockClient(siteId)
    jest.mocked(requireAccountingAccess).mockResolvedValue(db)
    const rpc = jest.spyOn(db, 'rpc')
    const chart = await getAllAccounts(siteId)
    expect(new Set(chart.map(a => a.code)).size).toBe(chart.length)
    const entries = await listJournalEntries(siteId, demo.closedStart, demo.today, 'payroll')
    expect(entries).toHaveLength(2)
    const dates = [demo.paidOn, demo.closedEnd]
    for (const [i, entry] of entries.entries()) {
      expect(entry).toMatchObject({ site_id: siteId, source_id: demo.closedRunId, source_type: 'payroll', status: 'posted', currency,
        entry_date: `${dates[i]}T00:00:00.000Z` })
      const lines = entry.journal_lines as { debit:number; credit:number; account_code:string }[]
      expect(lines).toHaveLength(i === 0 ? 2 : 5)
      expect(lines.reduce((s,l)=>s+l.debit-l.credit,0)).toBe(0)
      for (const line of lines) expect(chart.some(a => a.code === line.account_code)).toBe(true)
    }
    expect(entries[0].memo).toContain(`DEMO-WAGES-${demo.paidOn}`)
    expect(entries[0].idempotency_key).not.toBe(entries[1].idempotency_key)
    const accrual = { '5610':total(2000,0), '5620':total(100,0), '2400':total(0,1800), '2410':total(0,200), '2420':total(0,100) }
    expect(await getPnLReport(siteId,demo.closedEnd,demo.closedEnd,undefined,'payroll')).toEqual(accrual)
    const balances = await getBalanceSheetReport(siteId,demo.paidOn,undefined,'payroll')
    expect(balances).toEqual({ ...accrual, '2400':total(900,1800), '1000':total(0,900) })
    expect(await getBalanceSheetReport(siteId,demo.today,'JPY','payroll')).toEqual({})
    expect(await getBalanceSheetReport(siteId,demo.today)).toHaveProperty('4000')
    const obligations = demoPayrollObligations(demo)
    for (const [code,kind] of [['2400','wages'],['2410','withholding'],['2420','contribution']]) {
      expect(obligations.find(row => row.kind === kind)).toMatchObject({ run_id: demo.closedRunId, currency,
        outstanding: balances[code].credit - balances[code].debit, due_date: kind === 'wages' ? demo.paidOn : null })
    }
    expect(rpc).not.toHaveBeenCalled()
  },
)

it('does not accumulate last week’s payroll in a long-lived demo session', async () => {
  const site = 'demo-saas-en-123'
  const read = async () => {
    jest.mocked(requireAccountingAccess).mockResolvedValue(createDemoMockClient(site))
    return listJournalEntries(site, '2025-01-01', '2027-01-01', 'payroll')
  }
  const previous = await read()
  jest.setSystemTime(new Date('2026-01-12T00:00:00Z'))
  const next = await read()
  expect(next).toHaveLength(2)
  expect(next.every(entry => entry.source_id === getWorkforceDemo(site)!.closedRunId)).toBe(true)
  expect(next[0].source_id).not.toBe(previous[0].source_id)
})