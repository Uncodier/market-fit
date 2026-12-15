/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { financeReportCsv } from '@/app/finance/report-export'
import type { AccountingAccount } from '@/app/types'
import type { FinanceReportTab, ReportAmounts } from '@/app/finance/report-types'
import { licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, employee, install, mapping, other, owner, pg, site } from './accounting-fixture'

const write = (sql: string) => pg.call(sql, owner)
const snapshot = (from: string | null, until: string, currency = 'USD', target = site, all = false): ReportAmounts =>
  JSON.parse(pg.call(`select accounting_report_snapshot('${target}',${from ? `'${from}T00:00:00Z'` : 'NULL'},
    '${until}T00:00:00Z','${currency}',${from === null}${all ? '' : ",'payroll'"})`, admin))
const dr = (debit: number, credit = 0) => ({ debit, credit })
const cr = (credit: number) => dr(0, credit)

;(licensePostgresAvailable ? describe : describe.skip)('posted payroll in canonical finance reports (socket-only PostgreSQL)', () => {
  beforeAll(() => {
    install()
    pg.db(readFileSync('supabase/migrations/20260929223100_accounting_report_snapshot.sql', 'utf8'))
    pg.db(readFileSync('supabase/migrations/20261207010000_accounting_report_payroll_scope.sql', 'utf8'))
  }, 30_000)
  afterAll(() => pg.stop())

  it('recognizes cost once on the earned date and cash only on independently posted payment dates', () => {
    write(`select payroll_configure_accounts('${site}','${JSON.stringify(mapping)}')`)
    const review = `select payroll_review('${site}','2024-01-01'`
    const { revision } = JSON.parse(write(`${review})`))
    const { run } = JSON.parse(write(`${review},'${revision}')`))
    const post = () => write(`select payroll_post_journals('${site}','${run}')`)
    const remit = (kind: string, amount: number, date: string) => write(`select payroll_remit(
      '${site}','${run}','${employee}','${kind}',${amount},'${date}','Private payroll reference')`)

    const chart: AccountingAccount[] = JSON.parse(pg.call(`select json_agg(a) from
      (select code,label,type from accounting_accounts where site_id='${site}') a`, admin))
    const accounts = Object.fromEntries(chart.map(a => [a.code, a]))
    const csv = (tab: FinanceReportTab, amounts: ReportAmounts) => financeReportCsv({ tab, accounts, amounts, currency: 'USD' })
    remit('wages', 45.25, '2024-02-01')
    expect(snapshot(null, '2024-03-01')).toEqual({}) // closed and payment evidence, not posted
    // Other source on the same chart accounts; a draft is not a posting (even a malformed one).
    pg.db(`WITH e AS (INSERT INTO journal_entries(site_id,entry_date,source_type,status,currency)
      VALUES ('${site}','2024-01-07','manual','posted','USD') RETURNING id)
      INSERT INTO journal_lines(entry_id,account_code,debit,credit)
      SELECT id,code,debit,credit FROM e CROSS JOIN (VALUES('6001',2,0),('1010',0,2)) l(code,debit,credit);
      INSERT INTO journal_entries(site_id,entry_date,source_type,status,currency)
      VALUES ('${site}','2024-01-07','payroll','draft','USD')`)
    post(); post()
    const accrued = { '6001': dr(200), '6002': dr(10), '2401': cr(180), '2402': cr(20), '2403': cr(10) }
    expect(snapshot(null, '2024-01-07')).toEqual({})
    expect(snapshot('2024-01-07', '2024-01-08')).toEqual(accrued)
    expect(snapshot('2024-01-07', '2024-01-08', 'USD', site, true)).toEqual({ ...accrued, '6001': dr(202), '1010': cr(2) })
    expect(snapshot(null, '2024-02-01')).toEqual(accrued)
    expect(snapshot('2024-01-07', '2024-01-08', 'EUR')).toEqual({})
    expect(snapshot(null, '2024-03-01', 'USD', other)).toEqual({})
    expect(() => pg.call(`select accounting_report_snapshot('${site}',NULL,'2024-03-01','USD',true,'payroll')`, employee)).toThrow('access denied')
    expect(() => pg.call(`select accounting_report_snapshot('${site}',NULL,'2024-03-01','USD',true,'manual')`, admin)).toThrow('Invalid accounting report parameters')

    remit('withholding', 10, '2024-02-02'); remit('contribution', 5, '2024-02-02')
    const feb1 = { '1010': cr(45.25), '2401': dr(45.25) }
    expect(snapshot('2024-02-01', '2024-03-01')).toEqual(feb1) // later receipts still unposted
    post(); post()
    expect(snapshot('2024-02-01', '2024-02-02')).toEqual(feb1)
    expect(snapshot('2024-02-02', '2024-02-03')).toEqual({ '1010': cr(15), '2402': dr(10), '2403': dr(5) })
    const feb = snapshot('2024-02-01', '2024-03-01')
    expect(csv('pnl', feb).split('\r\n').slice(1)).toEqual(['"","Net Income","","USD",0'])
    const year = snapshot(null, '2025-01-01')
    expect(year).toEqual({ ...accrued, '1010': cr(60.25), '2401': dr(45.25, 180), '2402': dr(10, 20), '2403': dr(5, 10) })
    const pnl = csv('pnl', snapshot('2024-01-01', '2025-01-01'))
    expect(pnl).toContain('"","Net Income","","USD",-210')
    const bs = csv('bs', year)
    expect(bs).not.toContain('"expense"')
    expect(bs).toContain('"Retained Earnings (Net Income to Date)","equity","USD",210,0,-210')
    expect(bs).toContain('"asset","USD",0,60.25,-60.25')
    const tb = csv('tb', year)
    expect(tb).toContain('"expense","USD",200,0,200')
    expect(tb).toContain('"liability","USD",0,134.75,134.75')
    expect(tb).not.toContain('Retained Earnings')
  })

  it('fails closed on invalid journals only within the requested report scope', () => {
    // Historical/imported entries may predate the constraints. No invalid totals
    // should escape, and unrelated errors must not suppress a valid payroll view.
    pg.db(`INSERT INTO journal_entries(site_id,entry_date,source_type,status,currency)
      VALUES ('${site}','2040-01-01','manual','posted','USD')`)
    const report = (all = false) => snapshot('2040-01-01', '2040-01-02', 'USD', site, all)
    expect(report()).toEqual({})
    expect(() => report(true)).toThrow('ACCOUNTING_INVALID_JOURNAL')
    pg.db(`UPDATE journal_entries SET source_type='payroll' WHERE entry_date='2040-01-01'`)
    expect(() => report()).toThrow('ACCOUNTING_INVALID_JOURNAL')
    pg.db(`ALTER TABLE journal_entries DROP CONSTRAINT accounting_entry_currency_valid;
      UPDATE journal_entries SET currency=NULL WHERE entry_date='2040-01-01'`)
    expect(() => report()).toThrow('ACCOUNTING_UNKNOWN_CURRENCY')
  })
})