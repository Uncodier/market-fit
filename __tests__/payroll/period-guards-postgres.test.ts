/** @jest-environment node */
import { licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, branch, employee, install, mapping, owner, pg, second, site } from './accounting-fixture'

const call = (sql: string) => pg.call(sql, owner)
const assign = (who: string, start: string, end: string) => call(`select payroll_assign('${site}','${who}','${start}','${end}',
  'fixed',700,1.5,NULL,NULL,NULL,NULL,10,5,'Approved terms','Permanent')`)
const review = (start: string, end: string, revision?: string) => JSON.parse(call(`select payroll_review_period('${site}',
  '${start}','${end}',${revision ? `'${revision}'` : 'null'})`))
const close = (start: string, end: string) => review(start, end, review(start, end).revision)
const legacy = (start: string, revision?: string) => `select payroll_review('${site}','${start}'${revision ? `,'${revision}'` : ''})`
const history = (date: string) => JSON.parse(call(`select payroll_run_history('${site}','closed',0,'${date}','${date}')`))
const configure = (start: string) => call(`select payroll_configure_cutoff('${site}','${start}',true)`)
const dispatch = () => JSON.parse(pg.call('select payroll_process_cutoffs()', owner, 'service_role'))
const terminate = (day: string) => call(`select attendance_terminate_employment('${employee}','${day}','Departed')`)
const punch = (instant: string) => call(`select attendance_create_manual_punch('${site}','${employee}','${branch}',
  'in','${instant}','Missing opening',gen_random_uuid())`)

;(licensePostgresAvailable ? describe : describe.skip)('downstream variable payroll periods in socket-only PostgreSQL', () => {
  beforeAll(install, 30000)
  beforeEach(() => {
    pg.db(`truncate attendance_private.pay_contracts,attendance_private.pay_cutoffs,attendance_private.pay_runs,
      attendance_private.pay_accounting_control,attendance_punches,journal_entries cascade;
      update attendance_employees set enrollment_state='active',employment_active=true,last_employment_day=null`)
    for (const person of [employee, second]) assign(person, '2024-01-01', '2024-03-31')
  })
  afterAll(() => pg.stop())

  it.each([
    ['2024-01-02', '2024-01-04', '2024-01-03', '2024-01-05', '2024-01-06'],
    ['2024-01-02', '2024-01-17', '2024-01-16', '2024-01-18', '2024-01-19'],
  ])('uses the inclusive snapshot end for %s through %s across accruals, payments, slips and history', (start, end, before, after, due) => {
    const {run} = close(start, end)
    expect(history(end)).toMatchObject([{period: start, periodEnd: end}]); expect(history(after)).toEqual([])
    expect(JSON.parse(pg.call('select payroll_my_slips()', employee))).toMatchObject([{ period: start, periodEnd: end }])
    expect(JSON.parse(call('select payroll_my_slips()'))).toEqual([])
    expect(call(`select due_date from payroll_open_obligations('${site}') where kind='wages'`)).toBe(due)
    const remit = (day: string) => call(`select payroll_remit('${site}','${run}','${employee}','wages',1,'${day}','Verified receipt')`)
    expect(() => remit(before)).toThrow('Invalid payment evidence'); remit(end)
    call(`select payroll_configure_accounts('${site}','${JSON.stringify(mapping)}')`)
    call(`select payroll_lock_period('${site}','${before}')`)
    call(`select payroll_post_journals('${site}','${run}')`)
    expect(pg.db("select (entry_date at time zone 'UTC')::date from journal_entries order by memo")).toBe(`${end}\n${end}`)
    expect(() => punch(`${end}T23:59:59Z`)).toThrow('closed'); expect(punch(`${after}T00:00:00Z`)).toBeTruthy()
    expect(() => terminate(before)).toThrow('closed payroll'); expect(terminate(end)).toBe(employee)
  })

  it.each([['2024-01-03','2024-01-04'], ['2024-01-14','2024-01-15']])('guards precisely the dates a contract edit would change, through %s', (end, after) => {
    // Make the second employee a new hire for the assignment test, with no prior contract.
    pg.db(`truncate attendance_private.pay_contracts cascade`)
    const saved = assign(employee, '2024-01-01', '2024-03-31')
    close('2024-01-01', end)
    expect(() => assign(second, end, after)).toThrow('closed period'); expect(assign(second, after, after)).toBeTruthy()
    const shorten = (day: string) => call(`select payroll_end_contract('${site}','${saved}','${day}','Replace rate')`)
    expect(() => shorten('2024-01-02')).toThrow('closed period'); shorten(end)
  })

  it('refuses legacy preview/close and worker writes overlapping a custom draft or closed run', () => {
    const start = '2024-01-01', end = '2024-01-12', draft = review(start,end)
    for (const week of [start, '2024-01-08']) {
      expect(() => call(legacy(week))).toThrow('explicit dates'); expect(() => call(legacy(week,draft.revision))).toThrow('explicit dates')
      configure(week); expect(dispatch()).toEqual({failed: 1, processed: 0})
      expect(pg.db('select next_period,last_result from attendance_private.pay_cutoffs')).toBe(`${week}|review_required`)
    }
    expect(review(start,end,draft.revision).state).toBe('closed')
    configure('2024-01-08'); expect(dispatch()).toEqual({failed: 1, processed: 0})
    configure('2024-01-15'); expect(dispatch()).toEqual({failed: 1, processed: 0})
    expect(() => call(legacy('2024-01-15',draft.revision))).toThrow()
    expect(pg.db('select count(*) from attendance_private.pay_runs')).toBe('1')
  })

  it('preserves ordinary weekly scheduling, owner-only review and exact retry', () => {
    const week = '2024-01-01'; configure(week)
    expect(() => call('select payroll_process_cutoffs()')).toThrow('permission denied')
    expect(dispatch()).toEqual({failed: 0, processed: 1})
    expect(() => pg.call(legacy(week),admin)).toThrow('Payroll owner required')
    const draft = JSON.parse(call(legacy(week)))
    const closed = JSON.parse(call(legacy(week,draft.revision))); expect(closed.state).toBe('closed')
    expect(JSON.parse(call(legacy(week,draft.revision)))).toEqual(closed)
    expect(dispatch()).toEqual({failed: 0, processed: 1})
    expect(pg.db('select state from attendance_private.pay_runs order by period_start')).toBe('closed\ndraft')
  })

  it('keeps a superseded draft as evidence but excludes it from history and future cutoff decisions', () => {
    review('2024-01-02','2024-01-31')
    const saved = close('2024-01-01','2024-01-07')
    expect(JSON.parse(call(`select payroll_run_history('${site}','all',0)`))).toMatchObject([{state:'closed'}])
    expect(JSON.parse(call(legacy('2024-01-01')))).toEqual(saved)
    configure('2024-01-08'); expect(dispatch()).toEqual({failed: 0, processed: 1})
    expect(JSON.parse(call(legacy('2024-01-08'))).state).toBe('draft')
    expect(pg.db('select count(*) from attendance_private.pay_runs')).toBe('3')
  })

  it('uses independent local midnights across DST and queues only intervals touching the frozen day', () => {
    // Import a historical single-day snapshot in New York. The current calendar is UTC.
    const run = pg.db(`insert into attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot)
      values ('${site}','2024-03-10','USD','closed','frozen','{"zone":"America/New_York","periodEnd":"2024-03-10"}') returning id`)
    expect(pg.db('select extract(epoch from hi-lo)::int/3600 from attendance_private.closed_weeks')).toBe('23')
    call(`select attendance_configure_sign('${site}','${branch}',10,-20,100,25,'UTC')`)
    for (const [who, start, end] of [[employee, '03:59', '04:01'], [second, '04:00', '05:00']]) {
      pg.db(`insert into attendance_punches(site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone)
        select '${site}','${who}','${branch}',gen_random_uuid(),'${who}',1,action,t::timestamptz,'UTC'
        from (values ('in','2024-03-11 ${start}Z'),('out','2024-03-11 ${end}Z')) as shift(action,t)`)
      const args = `'${site}','${who}','${branch}','2024-03-11'`
      const {revision} = JSON.parse(call(`select attendance_timesheet_review(${args})`))
      const result = JSON.parse(call(`select attendance_timesheet_approve(${args},'${revision}')`))
      if (who === employee) expect(result).toEqual({outcome:'pending_adjustment',runIds:[run]})
      else expect(result.outcome).toBe('approved')
    }
  })
})
