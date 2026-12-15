import {licenseActor,licensePostgres} from '../security/site-license-postgres'

type Context={pg:ReturnType<typeof licensePostgres>;site:string;other:string;owner:string;worker:string;e:string;branch:string;
  assign:(basis?:string)=>string;read:(revision?:string)=>{run:string;revision:string}}
export function closedTimeCases({pg,site,other,owner,worker,e,branch,assign,read}:Context) {
  const punch=(act:string,at:string,zone='UTC')=>pg.db(`INSERT INTO attendance_punches(site_id,employee_id,location_id,request_id,recorded_by,policy_version,action,recorded_at,time_zone)
    VALUES('${site}','${e}','${branch}',gen_random_uuid(),'${worker}',1,'${act}','${at}','${zone}') RETURNING id`)
  const freeze=()=>{pg.call(assign('fixed'),owner);return read(read().revision)}
  const list=`select attendance_pending_adjustments('${site}')`
  const query=(day:string)=>`'${site}','${e}','${branch}','${day}'`
  const approval=(day:string)=>{const args=query(day), sheet=JSON.parse(pg.call(`select attendance_timesheet_review(${args})`,owner));return `select attendance_timesheet_approve(${args},'${sheet.revision}')`}
  it('routes racing batch and manual attempts to one frozen-run evidence row, never approved time or payment',async()=>{
    const frozen=freeze(),originalSlip=pg.db('table attendance_private.pay_slips')
    const start=punch('in','2024-01-03 08:00Z'), end=punch('out','2024-01-03 10:00Z')
    const [manual,batch]=await Promise.all([approval('2024-01-03'),`select attendance_validate_ordinary_week('${site}','2024-01-01')`].map(sql=>pg.concurrent(licenseActor(sql,owner)).then(v=>JSON.parse(v))))
    expect(manual).toEqual({outcome:'pending_adjustment',runIds:[frozen.run]});expect(batch).toMatchObject({approvedDays:0,pendingAdjustmentDays:1})
    const rows=JSON.parse(pg.call(list,owner));expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({run_id:frozen.run,work_date:'2024-01-03',evidence:[{start_source_id:start,end_source_id:end,minutes:120}]})
    expect(pg.db('select count(*) from attendance_timesheet_approvals')).toBe('0');expect(read()).toEqual(frozen);expect(pg.db('table attendance_private.pay_slips')).toBe(originalSlip)
    expect(()=>pg.call(list,worker)).toThrow();expect(()=>pg.call(list.replace(site,other),owner)).toThrow();expect(()=>pg.call(list,owner,'anon')).toThrow();expect(()=>pg.call('table attendance_private.pending_adjustments',owner)).toThrow()
  })
  it('checks actual interval overlap even with a branch work date before the frozen pay week',()=>{
    const frozen=freeze();punch('in','2023-12-31 23:30Z','America/Los_Angeles');punch('out','2024-01-01 00:30Z','America/Los_Angeles')
    expect(JSON.parse(pg.call(approval('2023-12-31'),owner))).toEqual({outcome:'pending_adjustment',runIds:[frozen.run]})
  })
  it('uses a half-open frozen week: time starting exactly at its end remains approvable',()=>{
    freeze();punch('in','2024-01-08 00:00Z','America/Los_Angeles');punch('out','2024-01-08 01:00Z','America/Los_Angeles')
    expect(JSON.parse(pg.call(approval('2024-01-07'),owner)).outcome).toBe('approved')
    expect(JSON.parse(pg.call(list,owner))).toEqual([])
  })
  it('recognizes a proposed checkout beyond cutoff which would pair to an opening in the frozen run',()=>{
    const frozen=freeze();punch('in','2024-01-07 23:00Z')
    pg.db(`INSERT INTO attendance_employee_locations(site_id,employee_id,location_id) VALUES('${site}','${e}','${branch}') ON CONFLICT DO NOTHING`)
    const r=JSON.parse(pg.call(`select attendance_request_correction('${site}','${branch}',NULL,'out','2024-01-08 01:00Z','Missing clock-out',gen_random_uuid())`,worker))
    expect(JSON.parse(pg.call(`select attendance_review_correction('${site}','${r.id}','approved','Reviewed')`,owner)).decisionOutcome).toBe('pending_adjustment')
    expect(JSON.parse(pg.call(list,owner))).toMatchObject([{run_id:frozen.run,correction_id:r.id}])
    expect(pg.db(`select issue from attendance_private.time_rows('${site}','${e}')`)).toBe('Open clock-in')
  })
  it('links a correction for a frozen approval; exact retries do not apply the change or duplicate review',()=>{
    pg.call(assign(),owner);punch('in','2024-01-02 08:00Z');const end=punch('out','2024-01-02 10:00Z');pg.call(approval('2024-01-02'),owner)
    const frozen=read(read().revision);const request=JSON.parse(pg.call(`select attendance_request_correction('${site}','${branch}','${end}','out','2024-01-02 11:00Z','Checkout time',gen_random_uuid())`,worker))
    const decide=`select attendance_review_correction('${site}','${request.id}','approved','Reviewed evidence')`
    for(let i=0;i<2;i++)expect(JSON.parse(pg.call(decide,owner))).toMatchObject({decisionOutcome:'pending_adjustment',status:'pending_adjustment'})
    expect(()=>pg.call(decide.replace('approved','rejected'),owner)).toThrow('Already reviewed')
    expect(JSON.parse(pg.call(list,owner))).toMatchObject([{run_id:frozen.run,correction_id:request.id}]);expect(read()).toEqual(frozen)
    expect(pg.db('select minutes from attendance_timesheet_intervals')).toBe('120');expect(pg.db(`select end_at='2024-01-02 10:00Z' from attendance_private.time_rows('${site}','${e}')`)).toBe('t')
  })
}
