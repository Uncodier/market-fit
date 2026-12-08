/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licenseActor, licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, branch, employee, install, mapping, other, owner, pg, second, site } from './accounting-fixture'

const call = (sql: string) => pg.call(sql, owner)
const configure = (m = mapping) => `select payroll_configure_accounts('${site}','${JSON.stringify(m)}')`
const review = (revision?: string) => JSON.parse(call(`select payroll_review('${site}','2024-01-01'${revision ? `,'${revision}'` : ''})`))
const closed = () => review(review().revision).run as string
const post = (run: string) => `select payroll_post_journals('${site}','${run}')`
const remit = (run: string, who: string, kind: string, amount: number, day = 9) => call(`select payroll_remit('${site}','${run}','${who}','${kind}',${amount},'2024-01-${String(day).padStart(2,'0')}','Private reference ${day}')`)
const list = `select payroll_accounting_runs('${site}',0)`
const book = () => pg.db(`select string_agg(account_code||':'||debit::float8||':'||credit::float8,',' order by account_code) from journal_lines group by entry_id order by 1`)

;(licensePostgresAvailable ? describe : describe.skip)('authorized payroll journals in socket-only PostgreSQL', () => {
  beforeAll(install, 30000)
  beforeEach(() => pg.db(`truncate attendance_private.pending_adjustments,attendance_timesheet_approvals,attendance_timesheet_intervals,attendance_private.pay_settlement_links,attendance_private.pay_accruals,attendance_private.pay_accounting_control,
    attendance_private.pay_remittances,attendance_private.pay_slips,attendance_private.pay_runs,journal_lines,journal_entries;
    update accounting_accounts set active=true`))
  afterAll(() => pg.stop())

  it('recovers pre-fix approvals missing from closed statements without duplicating time or changing journals',()=>{
    const run = closed(), before = review().snapshot
    // Simulate an approval written by the old workflow after the week had already closed.
    pg.db(`WITH a AS (INSERT INTO attendance_timesheet_approvals(site_id,employee_id,location_id,work_date,approved_by,revision)
      VALUES('${site}','${employee}','${branch}','2024-01-07','${owner}',repeat('a',64)) RETURNING id)
      INSERT INTO attendance_timesheet_intervals(approval_id,start_source_id,end_source_id,start_at,end_at,time_zone,minutes,classification)
      SELECT id,gen_random_uuid(),gen_random_uuid(),'2024-01-07T23:00Z','2024-01-08T02:00Z','UTC',180,'worked' FROM a`)
    const reconcile=readFileSync('supabase/migrations/20261205030300_attendance_late_approval_reconciliation.sql','utf8')
    pg.db(reconcile);pg.db(reconcile)
    const [item]=JSON.parse(call(`select attendance_pending_adjustments('${site}')`))
    expect(item).toMatchObject({run_id:run,employee_id:employee,work_date:'2024-01-07',evidence:[{minutes:60}]})
    expect(pg.db('select count(*) from attendance_private.pending_adjustments')).toBe('1')
    expect(review().snapshot).toEqual(before); expect(book()).toBe('')
  })

  it('books closed totals and payment-day aggregates once under simultaneous retries; never publishes private dimensions or evidence', async () => {
    call(configure()); const run = closed()
    expect(JSON.parse(call(list))).toEqual([{id:run,period:'2024-01-01',currency:'USD',gross:200}])
    const receipt = remit(run,employee,'wages',20); remit(run,second,'wages',30); remit(run,second,'withholding',7); remit(run,employee,'contribution',3)
    const [a,b] = await Promise.all([0,1].map(() => pg.concurrent(licenseActor(post(run),owner))))
    expect(a).toBe(b); expect(JSON.parse(a).settlements).toHaveLength(1)
    expect(book()).toBe('1010:0:60,2401:50:0,2402:7:0,2403:3:0\n2401:0:180,2402:0:20,2403:0:10,6001:200:0,6002:10:0')
    const publicRows = pg.call(`select to_jsonb(e)||jsonb_build_object('lines',(select jsonb_agg(to_jsonb(l)) from journal_lines l where l.entry_id=e.id)) from journal_entries e`,admin)
    expect(publicRows.split('\n')).toHaveLength(2)
    for (const row of publicRows.split('\n').map(r => JSON.parse(r))) {
      expect(row).toMatchObject({source_type:'payroll',source_id:run,status:'posted',currency:'USD'})
      expect(new Date(row.entry_date).toISOString().slice(0,10)).toBe(row.memo === 'Payroll accrual' ? '2024-01-07' : '2024-01-09')
      expect(row.lines.every((l: Record<string,unknown>) => Object.entries(l).every(([k,v]) => !k.endsWith('_id') || k==='entry_id' || v===null))).toBe(true)
    }
    for (const value of ['Private',employee,second,receipt,'employee_id','reference','snapshot']) expect(publicRows).not.toContain(value)
    expect(() => pg.call('table attendance_private.pay_settlement_links',admin)).toThrow('permission denied')
    call(configure({...mapping,wages:'2411'})); remit(run,second,'wages',5,10)
    expect(JSON.parse(call(post(run))).settlements).toHaveLength(2)
    expect(book()).toContain('1010:0:5,2401:5:0');expect(book()).not.toContain('2411:')
  })

  it('rejects guessed sites, drafts, forged sources, different roles, wrong chart types and inactive accounts', () => {
    expect(() => call(configure({...mapping,cash:'2411'}))).toThrow('classification')
    call(configure()); const draft=review(); expect(JSON.parse(call(list))).toEqual([]); expect(() => call(post(draft.run))).toThrow()
    const run=closed(); for (const who of [employee,admin]) expect(() => pg.call(post(run),who)).toThrow()
    expect(() => pg.call(post(run),owner,'service_role')).toThrow('permission denied')
    expect(() => call(post(run).replace(site,other))).toThrow()
    pg.db("update accounting_accounts set active=false where code='1010'");expect(() => call(post(run))).toThrow('classification')
    expect(() => call(`select accounting_save_journal('${site}','{"source_type":"payroll"}','[]')`)).toThrow('must be manual')
    expect(() => call(`select accounting_replace_source_journals('${site}','sale','${run}','[]',now(),'posted')`)).toThrow('permission denied')
    expect(() => pg.call(`select accounting_replace_source_journals('${site}','payroll','${run}','[]',now(),'posted')`,owner,'service_role')).toThrow('Invalid source')
    expect(pg.db('select count(*) from journal_entries')).toBe('0')
  })

  it('rolls back all new entries and evidence links on a failed settlement, and never reopens a locked date', () => {
    call(configure()); const run=closed(); remit(run,employee,'wages',20)
    pg.db("alter table journal_entries add constraint simulate_failure check(memo <> 'Payroll settlement')")
    try { expect(() => call(post(run))).toThrow('simulate_failure') }
    finally { pg.db('alter table journal_entries drop constraint simulate_failure') }
    for (const t of ['journal_entries','journal_lines','attendance_private.pay_accruals','attendance_private.pay_settlement_links']) expect(pg.db(`select count(*) from ${t}`)).toBe('0')
    const booked=call(post(run));call(`select payroll_lock_period('${site}','2024-01-10')`)
    expect(call(post(run))).toBe(booked)
    expect(() => call(`select payroll_lock_period('${site}','2024-01-06')`)).toThrow('backwards')
    remit(run,second,'wages',15,10); expect(() => call(post(run))).toThrow('period is locked')
    expect(pg.db('select count(*) from attendance_private.pay_settlement_links')).toBe('1')
  })
  it('refuses to replace a custom source restriction and leaves it intact', () => {
    pg.db(`alter table journal_entries drop constraint journal_entries_source_type_check;
      alter table journal_entries add constraint journal_entries_source_type_check check(source_type <> 'purchase')`)
    expect(() => pg.db(readFileSync('supabase/migrations/20261205024500_payroll_accounting.sql','utf8'))).toThrow('Unexpected journal source constraint')
    expect(pg.db("select pg_get_constraintdef(oid) from pg_constraint where conrelid='journal_entries'::regclass and conname='journal_entries_source_type_check'" )).toContain("<> 'purchase'")
  })

})
