/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgresAvailable } from '../security/site-license-postgres'
import { admin, branch, employee, install, other, owner, pg, second, site } from './accounting-fixture'
import { review, runHistory, setup } from '@/lib/payroll/contracts'
import { contractList } from '@/app/hr/contracts/model'

const call = (sql: string) => pg.call(`select ${sql}`,owner)
type Period = {start:string;end:string;payDate:string;scheduleKey:string;frequency:string;employeeCount:number}
const periods = (): Period[] => JSON.parse(call(`payroll_period_context('${site}')`)).periods
const history = () => runHistory.parse(JSON.parse(call(`payroll_run_history('${site}','all',0)`)))
const list = () => contractList.parse(JSON.parse(call(`hr_contracts('${site}','','all',0)`)))
const preview = ({start,end,scheduleKey}:Period, rev?:string) => review.parse(JSON.parse(call(
  `payroll_review_period('${site}','${start}','${end}','${scheduleKey}',${rev ? `'${rev}'` : 'null'})`)))
const close = (p:Period) => preview(p,preview(p).revision)
const assign = (who:string,frequency:string,rate=30000,unit='monthly',lag=0,start='2024-01-01',end='2024-03-31',track=false) =>
  call(`payroll_assign('${site}','${who}','${start}','${end}','${unit==='hourly'?'hourly':'fixed'}',${rate},1.5,null,null,null,null,
    10,5,'New terms','Permanent','${frequency}',${lag},${track},'${unit}')`)
const punch = (person:string,action='in',hour='09') => call(`attendance_create_manual_punch('${site}','${person}','${branch}',
  '${action}','2024-01-02 ${hour}:00 UTC','Missing entry',gen_random_uuid())`)
const dispatch = () => JSON.parse(pg.call('select payroll_process_cutoffs()',owner,'service_role'))

;(licensePostgresAvailable ? describe : describe.skip)('contract payroll scheduling in isolated PostgreSQL',()=>{
  beforeAll(()=>{
    install()
    pg.db(`alter table settings add column currency text default 'USD', add column business_hours jsonb default '[]'`)
    const old=JSON.parse(call(`payroll_review_period('${site}','2024-01-01','2024-01-07')`))
    call(`payroll_review_period('${site}','2024-01-01','2024-01-07','${old.revision}')`)
    for (const file of ['20261207010300_employee_detail','20261207011100_payroll_employee_earnings','20261207011300_hr_contracts',
      '20261221020000_company_payroll_calendar','20261221040000_contract_pay_rules','20261221040100_employee_payroll_guards',
      '20261221040200_contract_pay_periods']) pg.db(readFileSync(`supabase/migrations/${file}.sql`,'utf8'))
  },30000)
  afterAll(()=>pg.stop())

  it('keeps closed legacy runs and their original weekly terms without paying twice',()=>{
    expect(list().rows[0]).toMatchObject({rate_unit:'weekly',frequency:'weekly',pay_lag:2})
    expect(periods()).toEqual([])
    const [row]=history()
    expect(row).toMatchObject({scheduleKey:'',state:'closed',gross:200})
    expect(preview({start:row.period,end:row.periodEnd,scheduleKey:''} as Period).state).toBe('closed')
  })

  describe('new contracts',()=>{
    beforeEach(()=>{
      pg.db(`truncate attendance_private.pay_calendars, attendance_punches, attendance_timesheet_approvals cascade;
        delete from settings; insert into settings(site_id,legal_name,currency,business_hours) values
          ('${site}','Test employer','MXN','[{"timezone":"UTC"}]')`)
      expect(setup.parse(JSON.parse(call(`payroll_setup('${site}')`))).calendar?.currency).toBe('MXN')
    })
    it('pays two equal halves without requiring punches and handles leap days and odd cents',()=>{
      assign(employee,'semimonthly',30000,'monthly',2,'2024-02-01','2024-02-29')
      assign(second,'semimonthly',100.01,'monthly',2,'2024-02-01','2024-02-29',true)
      const [first]=periods()
      expect(first).toMatchObject({start:'2024-02-01',end:'2024-02-15',payDate:'2024-02-17',employeeCount:2})
      const a=close(first)
      expect(a.snapshot.employees[0]).toMatchObject({gross:15000,net:13500,withholding:1500,contribution:750})
      expect(periods()[0]).toMatchObject({start:'2024-02-16',end:'2024-02-29',payDate:'2024-03-02'})
      const b=close(periods()[0])
      expect(b.snapshot.employees[0].gross).toBe(15000)
      expect(a.snapshot.gross+b.snapshot.gross).toBeCloseTo(30100.01)
      expect(periods()).toEqual([])
      expect(preview(first,a.revision).run).toBe(a.run)
      expect(pg.db('select count(*) from attendance_private.pay_slips')).toBe('4')
    })
    it('keeps approvals, corrections, earnings and history independent for simultaneous weekly and monthly payroll',()=>{
      assign(employee,'weekly',700,'weekly')
      assign(second,'monthly')
      const [week,month]=periods()
      expect(week).toMatchObject({start:'2024-01-01',end:'2024-01-07',frequency:'weekly'})
      expect(month).toMatchObject({start:week.start,end:'2024-01-31',frequency:'monthly'})
      const stale=preview(month)
      expect(close(week).snapshot.gross).toBe(700)
      expect(()=>punch(employee)).toThrow('Payroll week is closed')
      punch(second)
      const bonus=(id:string)=>call(`payroll_add_earning('${site}','${id}',gen_random_uuid(),'bonus','2024-01-02','Extra',25)`)
      expect(()=>bonus(employee)).toThrow('not open')
      bonus(second)
      expect(()=>preview(month,stale.revision)).toThrow('changed')
      expect(close(month).snapshot.gross).toBe(30025)
      expect(history()).toHaveLength(2)
      expect(new Set(history().map(r=>r.scheduleKey)).size).toBe(2)
      expect(periods().map(p=>p.start)).toEqual(['2024-01-08','2024-02-01'])
      expect(()=>preview({...periods()[0],end:'2024-01-31'})).toThrow('eligible')
    })
    it('anchors a partial fortnight to the company week and keeps hourly payroll blocked until approval',()=>{
      pg.db('update settings set week_start=7')
      assign(employee,'biweekly',700,'weekly',1,'2024-01-03')
      expect(()=>assign(second,'weekly',20,'hourly')).toThrow()
      assign(second,'weekly',20,'hourly',0,'2024-01-01','2024-03-31',true)
      expect(JSON.parse(call(`attendance_validate_ordinary_week('${site}','2023-12-31')`))).toMatchObject({checkedEmployees:0})
      expect(()=>call(`attendance_validate_ordinary_week('${site}','2024-01-01')`)).toThrow('Completed contract week required')
      const [hourly,fortnight]=periods()
      expect(fortnight).toMatchObject({start:'2024-01-03',end:'2024-01-13',payDate:'2024-01-14'})
      expect(close(fortnight).snapshot.gross).toBe(1100)
      const blocked=preview(hourly)
      expect(blocked.snapshot.blocked).toBe(true)
      expect(()=>preview(hourly,blocked.revision)).toThrow('blocked')
      punch(second); punch(second,'out','17')
      const rev=JSON.parse(call(`attendance_timesheet_review('${site}','${second}','${branch}','2024-01-02')`)).revision
      call(`attendance_timesheet_approve('${site}','${second}','${branch}','2024-01-02','${rev}')`)
      expect(close(hourly).snapshot.gross).toBe(160)
    })
    it('reports approved time only when requested without changing either salary',()=>{
      for (const id of [employee,second]) {
        assign(id,'semimonthly',30000,'monthly',0,'2024-01-01','2024-01-31',id===employee)
        punch(id); punch(id,'out','17')
        const rev=JSON.parse(call(`attendance_timesheet_review('${site}','${id}','${branch}','2024-01-02')`)).revision
        call(`attendance_timesheet_approve('${site}','${id}','${branch}','2024-01-02','${rev}')`)
      }
      const people=close(periods()[0]).snapshot.employees
      expect(people.map(p=>p.gross)).toEqual([15000,15000])
      expect(people.map(p=>p.lines[0].ordinaryMinutes)).toEqual([480,0])
      expect(people.map(p=>p.lines[0].segments.length)).toEqual([1,0])
    })
    it('copies the schedule with a template, prorates partial months and invalidates a draft when membership changes',()=>{
      const id=assign(employee,'monthly',3100,'monthly',3,'2024-01-16','2024-01-31')
      const [period]=periods()
      const draft=preview(period)
      expect(draft.snapshot.gross).toBe(1600)
      const template=call(`payroll_template_save('${site}','${id}','Office')`)
      call(`payroll_template_assign('${site}','${template}','${second}','2024-01-16','2024-01-31',6200,'New contract')`)
      expect(list().rows).toHaveLength(2)
      expect(()=>preview(period,draft.revision)).toThrow('eligible')
      expect(history()).toEqual([])
      const [updated]=periods()
      expect(updated).toMatchObject({employeeCount:2,frequency:'monthly',payDate:'2024-02-03'})
      expect(close(updated).snapshot.gross).toBe(4800)
      expect(()=>call(`payroll_end_contract('${site}','${id}','2024-01-28','Early departure')`)).toThrow('closed period')
    })
    it('closes a revised contract only through its revised end and continues on the replacement schedule',()=>{
      const id=assign(employee,'monthly',3100)
      call(`hr_revise_contract('${site}','${id}','2024-01-11','2024-03-31','fixed',700,1.5,null,null,null,null,
        10,5,'New salary','Permanent','weekly',0,false,'weekly')`)
      const [first]=periods()
      expect(first.end).toBe('2024-01-10')
      expect(close(first).snapshot.gross).toBe(1000)
      const [next]=periods()
      expect(next).toMatchObject({frequency:'weekly',start:'2024-01-11',end:'2024-01-14'})
      expect(close(next).snapshot.gross).toBe(400)
    })
    it('prepares drafts only after authorization, never publishes receipts or duplicates a draft',()=>{
      assign(employee,'semimonthly')
      assign(second,'weekly',700,'weekly')
      expect(dispatch().processed).toBe(0)
      call(`payroll_configure_cutoff('${site}',true)`)
      expect(dispatch()).toEqual({processed:1,failed:0})
      expect(dispatch()).toEqual({processed:1,failed:0})
      expect(dispatch().processed).toBe(0)
      expect(history()).toEqual(expect.arrayContaining([
        expect.objectContaining({state:'draft',gross:15000}),expect.objectContaining({state:'draft',gross:700}),
      ]))
      expect(pg.db('select count(*) from attendance_private.pay_slips')).toBe('0')
      call(`payroll_configure_cutoff('${site}',false)`)
      close(periods()[0]); expect(dispatch().processed).toBe(0)
      expect(()=>pg.call(`select payroll_period_context('${site}')`,admin)).toThrow()
      expect(()=>call(`payroll_period_context('${other}')`)).toThrow()
      expect(()=>call('payroll_process_cutoffs()')).toThrow('permission denied')
    })
  })
})