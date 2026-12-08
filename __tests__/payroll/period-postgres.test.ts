/** @jest-environment node */
import { licenseActor, licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, branch, employee, install, other, owner, pg, second, site } from './accounting-fixture'

const call = (sql: string) => pg.call(sql, owner)
const calendar = (zone = 'UTC', weekStart = 1) =>
  call(`select payroll_calendar('${site}','Period employer','USD','${zone}',${weekStart},2)`)
const contextSql = (target = site) => `select payroll_period_context('${target}')`
const context = () => JSON.parse(call(contextSql()))
const reviewSql = (from: string, to: string, rev?: string, target = site) =>
  `select payroll_review_period('${target}','${from}','${to}'${rev ? `,'${rev}'` : ''})`
const review = (from: string, to: string, rev?: string) => JSON.parse(call(reviewSql(from, to, rev)))
const close = (from: string, to: string) => review(from, to, review(from, to).revision)
const slips = (user = employee) => JSON.parse(pg.call('select payroll_my_slips()', user))
const assign = (start: string, end: string, basis = 'fixed', rate = 700, who = employee, weekly = 2400) =>
  call(`select payroll_assign('${site}','${who}','${start}','${end}','${basis}',${rate},1.5,
    null,${weekly},null,120,10,5,'Published period terms','Permanent')`)

function approved(start: string, end: string) {
  pg.db(`with a as (
    insert into attendance_timesheet_approvals(site_id,employee_id,location_id,work_date,approved_by,revision)
    values ('${site}','${employee}','${branch}','${start}'::timestamptz at time zone 'UTC','${owner}','approved') returning id)
    insert into attendance_timesheet_intervals(approval_id,start_source_id,end_source_id,start_at,end_at,time_zone,minutes,classification)
    select id,gen_random_uuid(),gen_random_uuid(),'${start}','${end}','UTC',
      round(extract(epoch from ('${end}'::timestamptz-'${start}'::timestamptz))/60),'worked' from a`)
}

;(licensePostgresAvailable ? describe : describe.skip)('inclusive payroll periods on isolated PostgreSQL', () => {
  beforeAll(install, 30000)
  beforeEach(() => pg.db(`truncate attendance_private.pay_calendars, attendance_timesheet_approvals cascade`))
  afterAll(() => pg.stop())

  it('offers a free first start and rejects incomplete, inverted, nonfinite and overlong ranges without saving a run', () => {
    // Select a zone whose local day differs from UTC at the time the test runs.
    const zone = pg.db(`select case when (now() at time zone 'Pacific/Kiritimati')::date <> (now() at time zone 'UTC')::date
      then 'Pacific/Kiritimati' else 'Pacific/Pago_Pago' end`)
    calendar(zone)
    const localDate = `(now() at time zone '${zone}')::date`
    expect(context()).toEqual({ nextStart: null, latestEnd: pg.db(`select ${localDate}-1`) })
    for (const [start, end] of [['null', "'2024-01-01'"], ["'2024-01-02'", 'null'],
      ["'2024-01-02'", "'2024-01-01'"], ["'-infinity'", "'2024-01-01'"],
      [localDate, localDate], [localDate, `${localDate}+1`]]) {
      expect(() => call(`select payroll_review_period('${site}',${start},${end})`)).toThrow('completed payroll period')
    }
    expect(() => review('2024-01-01', '2025-01-01')).toThrow('366 days')
    expect(pg.db('select count(*) from attendance_private.pay_runs')).toBe('0')
    expect(review('2024-01-01', '2024-12-31').state).toBe('draft')
    expect(context().nextStart).toBeNull()
  })

  it('gates both RPCs and close by site, role and identity, not just possession of a draft revision', () => {
    calendar(); assign('2024-01-01', '2024-01-31')
    const { revision } = review('2024-01-03', '2024-01-03')
    for (const sql of [contextSql(), reviewSql('2024-01-03', '2024-01-03'), reviewSql('2024-01-03', '2024-01-03', revision)]) {
      expect(() => pg.call(sql, employee)).toThrow('Not authorized')
      expect(() => pg.call(sql, admin)).toThrow('Payroll owner required')
      expect(() => pg.call(sql.replace(site, other), owner)).toThrow('Not authorized')
      for (const role of ['anon', 'service_role']) expect(() => pg.call(sql, owner, role)).toThrow('permission denied')
    }
    expect(pg.db('select state from attendance_private.pay_runs')).toBe('draft')
    expect(slips()).toEqual([])
  })

  it('closes a calendar month across effective contracts and excludes out-of-range hours, contracts and employees', () => {
    calendar()
    assign('2023-12-01', '2024-01-14')
    assign('2024-01-15', '2024-02-15', 'hourly', 30)
    assign('2024-02-01', '2024-02-15', 'fixed', 350, second)
    approved('2023-12-31 08:00Z', '2023-12-31 09:00Z')
    approved('2024-01-15 08:00Z', '2024-01-15 10:00Z')
    approved('2024-01-31 22:00Z', '2024-02-01 02:00Z')
    const jan = close('2024-01-01', '2024-01-31')
    expect(jan.snapshot).toMatchObject({ periodStart: '2024-01-01', periodEnd: '2024-01-31', payDate: '2024-02-02',
      blocked: false, gross: 1520, withholding: 152, net: 1368, contribution: 76, employees: [{ employee, lines: [
        { contract: { basis: 'fixed' }, gross: 1400, ordinaryMinutes: 0 },
        { contract: { basis: 'hourly' }, gross: 120, ordinaryMinutes: 240 },
      ] }] })
    expect(slips(second)).toEqual([])
    expect(context().nextStart).toBe('2024-02-01')
    for (const [from, to] of [['2024-01-01', '2024-01-30'], ['2024-01-31', '2024-02-01'], ['2024-02-02', '2024-02-03']]) {
      expect(() => review(from, to)).toThrow(/closed period/)
    }
    const [janSlip] = slips()
    const personal = `select payroll_my_slip('${janSlip.id}')`
    const frozen = pg.call(personal, employee)
    expect(JSON.parse(frozen).statement).toMatchObject({ periodStart: '2024-01-01', periodEnd: '2024-01-31', net: 1368 })
    expect(pg.call(personal, second)).toBe('')
    const feb = close('2024-02-01', '2024-02-01')
    expect(feb.snapshot).toMatchObject({ gross: 110, employees: [
      { employee, gross: 60, lines: [{ ordinaryMinutes: 120 }] }, { employee: second, gross: 50 },
    ] })
    expect(slips()).toMatchObject([{ period: '2024-02-01', periodEnd: '2024-02-01' }, { period: '2024-01-01', periodEnd: '2024-01-31' }])
    expect(pg.call(personal, employee)).toBe(frozen)
    expect(review('2024-01-01', '2024-01-31', jan.revision)).toEqual(jan)
    expect(context().nextStart).toBe('2024-02-02')
  })

  it('carries ordinary and overtime cap usage across a cut and a rate change, resetting only on the configured workweek', () => {
    calendar('UTC', 3) // Wednesday, not Monday or the start of either pay period.
    assign('2024-01-03', '2024-01-07', 'hourly', 20, employee, 600)
    assign('2024-01-08', '2024-01-31', 'hourly', 30, employee, 600)
    approved('2024-01-03 08:00Z', '2024-01-03 16:00Z')
    approved('2024-01-07 08:00Z', '2024-01-07 11:00Z')
    approved('2024-01-08 08:00Z', '2024-01-08 11:00Z')
    approved('2024-01-10 08:00Z', '2024-01-10 10:00Z')
    const first = close('2024-01-03', '2024-01-07')
    expect(first.snapshot.employees[0].lines).toMatchObject([{ ordinaryMinutes: 600, extraMinutes: 60, gross: 230 }])
    const next = close('2024-01-08', '2024-01-10')
    expect(next.snapshot.employees[0].lines).toMatchObject([{ ordinaryMinutes: 120, extraMinutes: 180, gross: 195,
      segments: [{ ordinary: 0, extra: 180, overWeeklyCap: 120 }, { ordinary: 120, extra: 0, overWeeklyCap: 0 }] }])
  })

  it('conserves approved minutes across local midnight and the spring-forward boundary', () => {
    calendar('America/New_York'); assign('2024-03-01', '2024-03-31', 'hourly', 60)
    // 23:59:30 EST on March 9 through 03:00:30 EDT on March 10 is 121 elapsed minutes.
    approved('2024-03-10 04:59:30Z', '2024-03-10 07:00:30Z')
    const both = review('2024-03-09', '2024-03-10')
    expect(both.snapshot.gross).toBe(121)
    expect(close('2024-03-09', '2024-03-09').snapshot.gross).toBe(1)
    expect(close('2024-03-10', '2024-03-10').snapshot.gross).toBe(120)
  })

  it('continues after the latest historical weekly close without recalculating its stored slip or filling an older gap', () => {
    calendar()
    // These represent runs already issued before the dynamic-period migrations.
    // Insert newest first: nextStart is based on earned dates, not insertion order.
    for (const [start, end] of [['2024-01-15', '2024-01-21'], ['2024-01-01', '2024-01-07']]) {
      pg.db(`with legacy as (insert into attendance_private.pay_runs(site_id,period_start,currency,state,revision,snapshot)
        values ('${site}','${start}','USD','closed','legacy-hash',jsonb_build_object('periodStart','${start}',
        'periodEnd','${end}','zone','UTC','net',18,'employer','Historical employer')) returning id,snapshot)
        insert into attendance_private.pay_slips(site_id,run_id,employee_id,recipient,body)
        select '${site}',id,'${employee}','${employee}',snapshot || '{"lines":[]}'::jsonb from legacy`)
    }
    expect(context().nextStart).toBe('2024-01-22')
    expect(() => review('2024-01-08', '2024-01-14')).toThrow('day after the latest closed period')
    const old = review('2024-01-15', '2024-01-21')
    expect(old).toMatchObject({ state: 'closed', revision: 'legacy-hash', snapshot: { net: 18, employer: 'Historical employer' } })
    const [legacySlip] = slips(); const personal = `select payroll_my_slip('${legacySlip.id}')`
    const frozen = pg.call(personal, employee)
    assign('2024-01-22', '2024-02-29'); close('2024-01-22', '2024-01-31')
    expect(slips()).toMatchObject([{ period: '2024-01-22', periodEnd: '2024-01-31' },
      { period: '2024-01-15', periodEnd: '2024-01-21' }, { period: '2024-01-01', periodEnd: '2024-01-07' }])
    expect(pg.call(personal, employee)).toBe(frozen)
    expect(review('2024-01-15', '2024-01-21', 'legacy-hash')).toEqual(old)
  })

  it('rejects stale revisions after either a change of end date or newly approved work', () => {
    calendar(); assign('2024-01-01', '2024-01-31', 'hourly', 20)
    approved('2024-01-04 08:00Z', '2024-01-04 09:00Z')
    const short = review('2024-01-03', '2024-01-04')
    const long = review('2024-01-03', '2024-01-10')
    expect(long.run).toBe(short.run)
    expect(() => review('2024-01-03', '2024-01-04', short.revision)).toThrow('changed')
    expect(() => review('2024-01-03', '2024-01-10', short.revision)).toThrow('changed')
    approved('2024-01-10 08:00Z', '2024-01-10 10:00Z')
    expect(() => review('2024-01-03', '2024-01-10', long.revision)).toThrow('changed')
    expect(context().nextStart).toBeNull(); expect(slips()).toEqual([])
    expect(close('2024-01-03', '2024-01-10').snapshot.gross).toBe(60)
  })

  it('rolls back the entire close on a failed slip, then issues exactly one statement per employee on concurrent retry', async () => {
    calendar(); for (const person of [employee, second]) assign('2024-01-01', '2024-01-31', 'fixed', 700, person)
    const from = '2024-01-04', to = '2024-01-18', draft = review(from, to)
    const sql = reviewSql(from, to, draft.revision)
    pg.db(`alter table attendance_private.pay_slips add constraint simulate_slip_failure check(employee_id <> '${second}')`)
    try { expect(() => call(sql)).toThrow('simulate_slip_failure') }
    finally { pg.db('alter table attendance_private.pay_slips drop constraint simulate_slip_failure') }
    expect(pg.db(`select state, revision, closed_at is null, closed_by is null from attendance_private.pay_runs`))
      .toBe(`draft|${draft.revision}|t|t`)
    expect(pg.db('select count(*) from attendance_private.pay_slips')).toBe('0'); expect(context().nextStart).toBeNull()
    const results = await Promise.all([pg.concurrent(licenseActor(sql, owner)), pg.concurrent(licenseActor(sql, owner))])
    const closed = JSON.parse(results[0]); expect(closed).toMatchObject({ state: 'closed', run: draft.run, revision: draft.revision })
    expect(JSON.parse(results[1])).toEqual(closed)
    expect(review(from, to)).toEqual(closed)
    expect(() => review(from, to, 'other-revision')).toThrow('different revision')
    expect(pg.db('select count(*) from attendance_private.pay_runs')).toBe('1')
    expect(slips()).toHaveLength(1); expect(slips(second)).toHaveLength(1); expect(context().nextStart).toBe('2024-01-19')
  })

  it('serializes competing first closes: overlapping reviewed ranges cannot both become payable', async () => {
    calendar(); assign('2024-01-01', '2024-02-29')
    const ranges = [['2024-01-10', '2024-01-31'], ['2024-01-20', '2024-02-01']]
    const sql = ranges.map(([from, to]) => reviewSql(from, to, review(from, to).revision))
    const results = await Promise.allSettled(sql.map(query => pg.concurrent(licenseActor(query, owner))))
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const loser = results.findIndex(r => r.status === 'rejected')
    expect(() => call(sql[loser])).toThrow('day after the latest closed period')
    expect(pg.db(`select state from attendance_private.pay_runs order by state`)).toBe('closed\ndraft')
    const [from, to] = ranges[1 - loser]
    expect(slips()).toMatchObject([{ period: from, periodEnd: to }])
    expect(context().nextStart).toBe(pg.db(`select '${to}'::date+1`))
  })
})