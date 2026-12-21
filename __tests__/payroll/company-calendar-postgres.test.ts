/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licenseActor, licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, employee, install, other, owner, pg, site } from './accounting-fixture'

const call = (sql: string) => pg.call(sql, owner)
const setup = `select payroll_setup('${site}')`
const calendar = () => JSON.parse(call(setup)).calendar
const save = (week = 7, lag = 3) => `select payroll_calendar('${site}',${week},${lag})`
const assign = `select payroll_assign('${site}','${employee}','2024-01-01','2024-01-07',
  'fixed',100,1.5,NULL,NULL,NULL,NULL,10,5,'Private terms','Permanent')`
const clear = () => pg.db('truncate attendance_private.pay_calendars cascade; delete from settings;')

;(licensePostgresAvailable ? describe : describe.skip)('Company payroll calendar on isolated PostgreSQL', () => {
  beforeAll(() => {
    install()
    pg.db(`alter table settings add column currency text default 'USD', add column business_hours jsonb default '[]'`)
    for (const file of ['20261207010300_employee_detail', '20261207011100_payroll_employee_earnings',
      '20261207011300_hr_contracts', '20261221020000_company_payroll_calendar']) {
      pg.db(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'))
    }
  }, 30000)
  afterAll(() => pg.stop())

  it('retains the previously published calendar and cannot overwrite it', () => {
    expect(calendar()).toMatchObject({ employer:'Private employer', currency:'USD', zone:'UTC', pay_lag:2, editable:false })
    expect(() => call(save())).toThrow('Immutable payroll record')
    expect(() => call(`select payroll_calendar('${site}','Fake','USD','UTC',1,0)`)).toThrow()
  })

  it('does not initialize on denied access, and defaults once without a settings row', () => {
    clear()
    expect(() => pg.call(setup, admin)).toThrow('Payroll owner required')
    expect(() => call(`select payroll_setup('${other}')`)).toThrow('Not authorized')
    expect(() => pg.call(setup, owner, 'anon')).toThrow('permission denied')
    expect(() => pg.call(save(), admin)).toThrow('Payroll owner required')
    expect(pg.db('select count(*) from attendance_private.pay_calendars')).toBe('0')
    expect(calendar()).toMatchObject({ employer:'Test site', currency:'USD', zone:'America/Mexico_City', week_start:1, pay_lag:0, editable:true })
    expect(calendar()).not.toHaveProperty('actor')
    expect(pg.db('select count(*) from attendance_private.pay_calendars')).toBe('1')
    for (const [week,lag] of [[0,2],[8,2],[1,-1],[1,32]]) expect(() => call(save(week,lag))).toThrow()
    call(save())
    expect(calendar()).toMatchObject({week_start:7,pay_lag:3})
  })

  it('opens Payroll and HR concurrently and calculates the first period without any calendar configuration', async () => {
    clear()
    const [register, payroll] = await Promise.all([
      pg.concurrent(licenseActor(`select hr_contracts('${site}','','all',0)`,owner)),
      pg.concurrent(licenseActor(setup,owner)),
    ])
    expect(JSON.parse(register)).toMatchObject({currency:'USD',count:0})
    expect(JSON.parse(payroll).calendar).toMatchObject({week_start:1,pay_lag:0})
    expect(pg.db('select count(*) from attendance_private.pay_calendars')).toBe('1')
    call(assign)
    const review = JSON.parse(call(`select payroll_review_period('${site}','2024-01-01','2024-01-07')`))
    expect(review.snapshot).toMatchObject({currency:'USD', employer:'Test site',payDate:'2024-01-07'})
  })

  it('inherits company changes until first use and freezes contract terms', () => {
    clear()
    pg.db(`insert into settings(site_id,legal_name,currency,business_hours) values
      ('${site}',' Example Inc ','MXN','[{"timezone":"America/Monterrey"},{"timezone":"UTC"}]')`)
    const employeeSetup = JSON.parse(call(`select payroll_employee_setup('${site}','${employee}')`))
    expect(employeeSetup.calendar).toMatchObject({ employer:'Example Inc', currency:'MXN', zone:'America/Monterrey', week_start:1,pay_lag:0 })
    call(save())
    pg.db(`update settings set currency='EUR',business_hours='{"timezone":"Europe/Madrid"}'`)
    expect(() => call(assign)).toThrow('Reload company payroll settings')
    expect(calendar()).toMatchObject({currency:'EUR',zone:'Europe/Madrid',week_start:7,pay_lag:3})
    call(assign)
    pg.db(`update settings set currency='USD',legal_name='Changed'`)
    expect(calendar()).toMatchObject({employer:'Example Inc',currency:'EUR',editable:false})
    expect(() => call(save(1,0))).toThrow('Immutable payroll record')
    const review = JSON.parse(call(`select payroll_review_period('${site}','2024-01-01','2024-01-07')`))
    expect(review.snapshot).toMatchObject({currency:'EUR', employer:'Example Inc',payDate:'2024-01-10'})
  })

  it('never substitutes an unsupported currency or invalid zone and respects enabled cutoffs', () => {
    clear()
    pg.db(`insert into settings(site_id,currency) values ('${site}','JPY')`)
    expect(calendar()).toBeNull()
    expect(() => call(save())).toThrow('Check company payroll settings')
    pg.db(`update settings set currency='CAD', business_hours='[{"timezone":"Unknown/City"}]'`)
    expect(calendar()).toBeNull()
    pg.db(`update settings set business_hours='[]'`)
    expect(calendar()).toMatchObject({currency:'CAD'})
    call(`select payroll_configure_cutoff('${site}','2024-01-01',true)`)
    expect(() => call(save())).toThrow('Immutable payroll record')
    call(`select payroll_configure_cutoff('${site}',null,false)`)
    expect(calendar().editable).toBe(true)
  })
})