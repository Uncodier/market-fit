/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgresAvailable, licenseUuid } from '../security/site-license-postgres'
import { admin, employee, install, other, owner, pg, second, site } from './accounting-fixture'

const call = (sql: string) => pg.call(sql, owner)
const list = (search = '', status = 'all', workspace = site, id?: string) =>
  `select hr_contracts('${workspace}','${search}','${status}',0${id ? `,'${id}'` : ''})`
const revise = (id: string, from: string, until = '2024-01-07') =>
  `select hr_revise_contract('${site}','${id}','${from}','${until}',
    'fixed',175,1.5,NULL,NULL,NULL,NULL,10,5,'Updated terms','Permanent')`
const read = (id: string) => JSON.parse(call(list('', 'all', site, id))).rows[0]
const employeeContract = () => JSON.parse(call(list('Private name A'))).rows[0].id as string

;(licensePostgresAvailable ? describe : describe.skip)('HR contracts on isolated PostgreSQL', () => {
  beforeAll(() => {
    install()
    for (const name of ['20261207011100_payroll_employee_earnings', '20261207011300_hr_contracts']) {
      pg.db(readFileSync(`supabase/migrations/${name}.sql`, 'utf8'))
    }
  }, 30000)
  beforeEach(() => {
    pg.db('truncate attendance_private.pay_contracts, attendance_private.pay_runs cascade')
    for (const person of [employee, second]) call(`select payroll_assign('${site}','${person}','2024-01-01','2024-01-07',
      'fixed',100,1.5,NULL,NULL,NULL,NULL,10,5,'Private terms','Permanent')`)
  })
  afterAll(() => pg.stop())

  it('searches across terms, filters by status, and exposes sensitive detail only to the same workspace owner', () => {
    const result = JSON.parse(call(list('private name a', 'expired')))
    expect(result).toMatchObject({ currency: 'USD', count: 1, rows: [{ employee: 'Private name A', rate: 100 }] })
    expect(result.rows[0]).not.toHaveProperty('reason')
    expect(read(result.rows[0].id)).toMatchObject({ reason: 'Private terms', withholding_pct: 10 })
    expect(JSON.parse(call(list('', 'upcoming'))).rows).toEqual([])
    expect(JSON.parse(call(list('', 'all', site, licenseUuid(901)))).rows).toEqual([])
    expect(() => call(list('', 'all', other))).toThrow('Not authorized')
    expect(() => pg.call(list(), admin)).toThrow('Payroll owner required')
    expect(() => pg.call(list(), owner, 'anon')).toThrow('permission denied')
  })

  it('rolls back the previous end if a replacement fails, then publishes two contiguous versions', () => {
    const id = employeeContract()
    expect(() => call(revise(id, '2024-01-03', '2024-01-02'))).toThrow()
    expect(read(id)).toMatchObject({ starts: '2024-01-01', ends: '2024-01-07', rate: 100, revisable: true })
    const newId = call(revise(id, '2024-01-03'))
    expect(read(id)).toMatchObject({ ends: '2024-01-02', rate: 100, revisable: false })
    expect(read(newId)).toMatchObject({ starts: '2024-01-03', ends: '2024-01-07', rate: 175, employee_id: employee })
    expect(() => call(revise(id, '2024-01-02'))).toThrow()
  })

  it('preserves attached earnings and closed periods', () => {
    const id = JSON.parse(call(list('Private name B'))).rows[0].id
    call(`select payroll_add_earning('${site}','${second}','${licenseUuid(902)}','bonus','2024-01-05','Recorded bonus',15)`)
    expect(() => call(revise(id, '2024-01-05'))).toThrow('existing payroll earnings')
    expect(read(id)).toMatchObject({ ends: '2024-01-07', rate: 100 })

    const firstId = employeeContract()
    const review = `payroll_review_period('${site}','2024-01-01','2024-01-02'`
    const { revision } = JSON.parse(call(`select ${review})`))
    call(`select ${review},'${revision}')`)
    expect(() => call(revise(firstId, '2024-01-02'))).toThrow('closed period')
    expect(read(firstId)).toMatchObject({ ends: '2024-01-07', rate: 100 })
  })
})