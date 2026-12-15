/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgresAvailable, licenseUuid } from '../security/site-license-postgres'
import { admin, employee, install, mapping, other, owner, pg, second, site } from './accounting-fixture'

const request = licenseUuid(717)
const add = (day='2024-01-03', amount=25.55, kind='commission', key=request, person=employee, workspace=site) =>
  `select payroll_add_earning('${workspace}','${person}','${key}','${kind}','${day}','Quarterly sales',${amount})`
const list = (person=employee) => `select payroll_employee_earnings('${site}','${person}',0)`
const review = (start:string,end:string,revision?:string) => JSON.parse(pg.call(`select payroll_review_period('${site}',
  '${start}','${end}',${revision ? `'${revision}'`:'null'})`,owner))
const close = (start:string,end:string) => review(start,end,review(start,end).revision)

;(licensePostgresAvailable ? describe : describe.skip)('one-time payroll earnings on isolated PostgreSQL', () => {
  beforeAll(() => {
    install()
    pg.db(readFileSync('supabase/migrations/20261207011100_payroll_employee_earnings.sql','utf8'))
  },30000)
  beforeEach(() => pg.db(`truncate attendance_private.pay_earnings, attendance_private.pay_runs,
    attendance_private.pay_accounting_control,journal_entries cascade`))
  afterAll(() => pg.stop())

  it('includes only the dated items for this employee, refreshes stale review, freezes one receipt and posts aggregate totals', () => {
    const first = review('2024-01-01','2024-01-04')
    const id = pg.call(add(),owner)
    expect(pg.call(add(),owner)).toBe(id)
    expect(() => pg.call(add(undefined,40),owner)).toThrow('Conflicting')
    pg.call(add('2024-01-05',80,'bonus',licenseUuid(718)),owner)
    expect(JSON.parse(pg.call(list(),owner))).toHaveLength(2)
    expect(JSON.parse(pg.call(list(second),owner))).toEqual([])
    expect(() => review('2024-01-01','2024-01-04',first.revision)).toThrow('changed')
    const run = close('2024-01-01','2024-01-04')
    // Weekly base 100 × 4/7 rounds to 57.14 for each employee. Only one earned the commission.
    expect(run.snapshot).toMatchObject({gross:139.83,net:125.85,withholding:13.98,contribution:6.99})
    const slips = JSON.parse(pg.call('select payroll_my_slips()',employee))
    const {statement} = JSON.parse(pg.call(`select payroll_my_slip('${slips[0].id}')`,employee))
    expect(statement).toMatchObject({periodEnd:'2024-01-04',gross:82.69,net:74.42,
      lines:[{earnings:[{id,kind:'commission',amount:25.55,description:'Quarterly sales',day:'2024-01-03'}]}]})
    expect(pg.call(add(),owner)).toBe(id) // Lost confirmation, identical retry after close.
    expect(() => pg.call(add('2024-01-03',5,'bonus',licenseUuid(719)),owner)).toThrow('not open')
    expect(pg.db('select count(*) from public.journal_entries')).toBe('0')
    pg.call(`select payroll_configure_accounts('${site}','${JSON.stringify(mapping)}')`,owner)
    pg.call(`select payroll_post_journals('${site}','${run.run}')`,owner)
    expect(Number(pg.db("select debit from journal_lines where account_code='6001'"))).toBe(139.83)
    const next=close('2024-01-05','2024-01-07')
    expect(next.snapshot.gross).toBe(165.72)
    expect(next.snapshot.employees.find((e:{employee:string})=>e.employee===employee).lines[0].earnings)
      .toMatchObject([{day:'2024-01-05',kind:'bonus',amount:80}])
  })

  it('rejects cross-tenant, unauthorized and invalid entries and cannot lose earnings by changing dates', () => {
    expect(() => pg.call(add(),admin)).toThrow()
    expect(() => pg.call(list(),employee)).toThrow()
    expect(() => pg.call(list(),owner,'anon')).toThrow('permission denied')
    expect(() => pg.call(add(undefined,1,'bonus',request,employee,other),owner)).toThrow()
    for(const invalid of [add('2024-01-08'),add(undefined,0),add(undefined,1.111),add(undefined,1,'override')])
      expect(() => pg.call(invalid,owner)).toThrow()
    pg.call(add(),owner)
    expect(() => close('2024-01-04','2024-01-05')).toThrow('skip a dated earning')
    const term = pg.db(`select id from attendance_private.pay_contracts where employee_id='${employee}'`)
    expect(() => pg.call(`select payroll_end_contract('${site}','${term}','2024-01-02','Change')`,owner)).toThrow('dated earning')
    expect(() => pg.call(`select attendance_terminate_employment('${employee}','2024-01-02','Departed')`,owner)).toThrow('dated earning')
  })
})