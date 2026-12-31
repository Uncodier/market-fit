/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { licenseActor, licensePostgresAvailable, licenseUuid } from '../security/site-license-postgres'
import { admin, branch, employee, install, other, owner, pg, site } from '../payroll/accounting-fixture'
import { candidateWorkspace, workspace, change, review } from '@/app/hr/recruitment/model'

const call = (q:string) => pg.call(`select ${q}`,owner)
const command = (data:unknown) => `recruitment_change('${site}','${JSON.stringify(change.parse(data))}')`
const save = (data:unknown) => call(command(data))
const load = () => workspace.parse(JSON.parse(call(`recruitment_workspace('${site}',1,'','Overview')`)))
const profile = {action:'portal',slug:'acme',name:'Acme',about:'About',notice:'Notice',published:true,talent:true}
const opening = {action:'job',slug:'support',title:'Support',branch,department:'Team',description:'Description',location:'Remote',capacity:1,internal:false}
const listing = () => JSON.parse(pg.call(`select recruitment_public('acme')`,owner,'anon'))
function publish() {
  save(profile)
  const id = save(opening)
  save({action:'publish',id,revision:load().jobs[0].revision,state:'Open'})
  return id
}
function submit(n:number, talent=false) {
  const p=listing()
  return `select recruitment_apply('acme',${talent?'null,null':`'support','${p.jobs[0].revision}'`},'${p.revision}',
    '${licenseUuid(n)}','Candidate ${n}','person${n}@example.test','Private resume',true,true)`
}
function accept(id:string,starts=load().today) {
  const today = load().today
  save({action:'offer',id,version:1,starts,expires:today,unit:'monthly',rate:3000,currency:'USD'})
  const offer = load().rows.find(r=>r.id===id)!.offer!.id
  const response={action:'respond',id,version:2,offer,state:'Accepted'}
  save(response)
  expect(()=>save(response)).toThrow()
  return {action:'hire',mode:'new',confirmed:true,id,offer,version:3,verifiedEmail:load().rows.find(r=>r.id===id)!.email}
}

;(licensePostgresAvailable ? describe : describe.skip)('Recruitment with isolated HR and payroll',()=>{
  beforeAll(()=>{
    install()
    pg.db(`alter table settings add column currency text default 'USD', add column business_hours jsonb default '[]';
      create table public.tasks(site_id uuid,assignee uuid,type text,status text,scheduled_date timestamptz,metadata jsonb)`)
    for (const file of ['20261207010300_employee_detail','20261207011100_payroll_employee_earnings','20261207011300_hr_contracts',
      '20261221020000_company_payroll_calendar','20261221040000_contract_pay_rules','20261221040100_employee_payroll_guards',
      '20261221040200_contract_pay_periods','20261227010000_recruitment','20261227010030_recruitment_permissions','20261227010100_recruitment_workspace',
      '20261227130000_recruitment_assistant','20261227151100_recruitment_candidate_detail','20261227173000_pending_recruitment_review',
      '20261231011000_agent_job_openings']) {
      pg.db(readFileSync(`supabase/migrations/${file}.sql`,'utf8'))
    }
  },30000)
  beforeEach(()=>pg.db('truncate recruitment_private.access,recruitment_private.portals,recruitment_private.openings,recruitment_private.candidates cascade'))
  afterAll(()=>pg.stop())

  it('only resolves published open application targets for the assigned site on the server',()=>{
    const id = publish()
    save({...opening,slug:'internal',internal:true})
    save({...opening,slug:'draft'})
    const sql = (target=site) => `select agent_job_openings('${target}')`
    const read = (target=site) => pg.call(sql(target),owner,'service_role')
    for (const role of ['anon','authenticated']) expect(()=>pg.call(sql(),owner,role)).toThrow()
    expect(read(other)).toBe('')
    expect(JSON.parse(read())).toEqual({slug:'acme',jobs:[{slug:'support',title:'Support',location:'Remote'}]})
    expect(pg.db(`begin; update sites set archived_at=now() where id='${site}'; ${sql()}; rollback`)).toBe('')
    expect(JSON.parse(pg.db(`begin; update locations set is_active=false where id='${branch}'; ${sql()}; rollback`)).jobs).toEqual([])
    save({action:'publish',id,revision:load().jobs.find(job=>job.id===id)!.revision,state:'Paused'})
    expect(JSON.parse(read()).jobs).toEqual([])
    save({...profile,revision:load().portal!.revision,published:false})
    expect(read()).toBe('')
  })

  it('resolves candidate IDs across submissions without falling back to another person or opening',()=>{
    publish()
    pg.call(submit(620),owner,'anon')
    const first=load().rows[0]
    const job=save({...opening,internal:true,slug:'office'})
    const second=save({action:'apply',candidate:first.candidate,job,resume:'Second',request:licenseUuid(621)})
    pg.call(submit(622,true),owner,'anon')
    const talent=load().rows.find(row=>row.stage==='Talent')!
    const detail=(id:string,application?:string)=>candidateWorkspace.parse(JSON.parse(call(
      `recruitment_candidate_detail('${site}','${id}',${application?`'${application}'`:'null'})`)))
    expect(detail(first.candidate).rows.map(r=>r.id)).toEqual([second])
    expect(detail(first.candidate,first.id).submissions.map(r=>r.id)).toEqual([second,first.id])
    expect(detail(talent.candidate).rows[0].stage).toBe('Talent')
    expect(()=>detail(first.candidate,talent.id)).toThrow()
    expect(()=>detail(first.id)).toThrow()
    expect(()=>pg.call(`select recruitment_candidate_detail('${site}','${first.candidate}')`,owner,'anon')).toThrow()
  })

  it('denies anonymous, admin, cross-site and private table access',()=>{
    for (const [actor,role,target] of [[owner,'anon',site],[admin,'authenticated',site],[owner,'authenticated',other]]) {
      expect(()=>pg.call(`select recruitment_workspace('${target}',1,'','Overview')`,actor,role)).toThrow()
      expect(()=>pg.call(`select recruitment_change('${target}','${JSON.stringify(profile)}')`,actor,role)).toThrow()
    }
    expect(()=>call('count(*) from recruitment_private.candidates')).toThrow()
  })
  it('isolates private jobs, refuses stale intake, handles simultaneous retries and spontaneous interest',async()=>{
    const id = publish()
    save({...opening,slug:'private',internal:true})
    expect(listing().jobs).toHaveLength(1)
    expect(listing().jobs[0]).not.toHaveProperty('branch')
    const first=licenseActor(submit(100),owner,'anon')
    await Promise.all([pg.concurrent(first),pg.concurrent(first)])
    expect(()=>pg.call(submit(100).replace('Private resume','Changed resume'),owner,'anon')).toThrow()
    expect(()=>pg.call(submit(100).replace('true,true','false,true'),owner,'anon')).toThrow()
    expect(load().total).toBe(1)
    expect(load().rows[0]).not.toHaveProperty('resume')
    expect(review.parse(JSON.parse(call(`recruitment_review('${site}','${load().rows[0].id}')`))).resume).toBe('Private resume')
    const stale=submit(101)
    save({action:'publish',id,revision:load().jobs.find(j=>j.id===id)!.revision,state:'Paused'})
    expect(()=>pg.call(stale,owner,'anon')).toThrow()
    pg.call(submit(102,true),owner,'anon')
    expect(load().counts).toEqual({Applied:1,Talent:1})
    expect(pg.db('select count(*) from recruitment_private.applications')).toBe('1')
    expect(pg.db('select count(*) from recruitment_private.talent_pool')).toBe('1')
    expect(JSON.stringify(listing())).not.toContain('Candidate')
    save({...profile,revision:load().portal!.revision,published:false})
    expect(pg.call(`select recruitment_public('acme')`,owner,'anon')).toBe('')
  })
  it('locks the final position, provisions once without attendance and accepts only matching contracts',async()=>{
    publish()
    pg.db(`create or replace function public.site_user_has_effective_access(uuid,uuid) returns boolean language sql as $$select $1='${site}' and $2='${owner}'$$;
      create function public.read_workspace_screen_scope(uuid) returns jsonb language sql as $$select '{"blocked_screens":[]}'::jsonb$$;`)
    const pending=(kind:string,slug='support',search='',actor=owner)=>JSON.parse(pg.db(`set role authenticated;
      set request.jwt.claims='{"sub":"${actor}","role":"authenticated","is_anonymous":false}';
      select recruitment_pending_review('${site}','${kind}','${slug}','${search}',1)`))
    for (const n of [111,112]) pg.call(submit(n),owner,'anon')
    expect(pending('hire')).toEqual({total:0,rows:[]})
    const hires=load().rows.map(a=>accept(a.id))
    expect(pending('hire').total).toBe(2)
    expect(pending('hire','absent').total).toBe(0)
    expect(pending('hire','support','candidate 111')).toEqual({total:1,rows:[{
      name:'Candidate 111',id:expect.any(String),version:3,slug:'support',title:'Support',starts:load().today,
    }]})
    expect(()=>pending('hire','support','',admin)).toThrow()
    expect(()=>pending('other')).toThrow()
    expect(()=>pending('hire','Invalid slug')).toThrow()
    expect(pending('contract').total).toBe(0)
    const results=await Promise.allSettled(hires.map(h=>pg.concurrent(licenseActor(`select ${command(h)}`,owner))))
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
    const hired=load().rows.find(r=>r.employee)!
    expect(pending('contract')).toMatchObject({total:1,rows:[{id:hired.id,version:4}]})
    expect(pending('hire').total).toBe(1)
    expect(save(hires.find(h=>h.id===hired.id))).toBe(hired.id)
    expect(load().jobs[0].state).toBe('Filled')
    const remaining=hires.find(h=>h.id!==hired.id)!
    save({action:'resolve',id:remaining.id,offer:remaining.offer,version:3,outcome:'Rejected',reason:'Position filled'})
    expect(load().rows.find(r=>r.id===remaining.id)).toMatchObject({stage:'Rejected',closed_reason:'Position filled',offer:{state:'Cancelled'}})
    expect(pg.db(`select enrollment_state from attendance_employees where id='${hired.employee}'`)).toBe('pending')
    const link={action:'contract',id:hired.id,version:4}
    expect(()=>save({...link,contract:pg.db('select id from attendance_private.pay_contracts limit 1')})).toThrow()
    const contract=call(`payroll_assign('${site}','${hired.employee}',current_date,null,'fixed',3000,1.5,null,null,null,null,0,0,'Review','Staff','monthly',0,false,'monthly')`)
    save({...link,contract})
    expect(pending('contract')).toEqual({total:0,rows:[]})
    pg.db(`drop function public.read_workspace_screen_scope(uuid);
      create or replace function public.site_user_has_effective_access(uuid,uuid) returns boolean language sql as $$ select false $$;`)
    expect(load().rows.find(r=>r.id===hired.id)?.contract).toBe(contract)
    expect(call(`recruitment_source('${site}','${hired.employee}','${contract}')`)).toBe(hired.id)
    expect(call(`recruitment_source('${site}','${employee}','${contract}')`)).toBe('')
    expect(()=>pg.call(`select recruitment_source('${site}','${hired.employee}',null)`,admin)).toThrow()
  })
  it('reuses an active employee and rolls back an invalid match',()=>{
    const job=publish()
    const id=save({action:'apply',job,name:'Employee',email:'staff@example.test',resume:'Internal move',request:licenseUuid(401)})
    const {offer,version}=accept(id)
    const hire={action:'hire',mode:'existing',id,offer,version,confirmed:true}
    const before=pg.db('select count(*) from attendance_employees')
    expect(()=>save({...hire,employee:licenseUuid(900)})).toThrow()
    expect(load().rows[0].stage).toBe('Offer')
    save({...hire,employee})
    expect(load().rows[0].employee).toBe(employee)
    expect(pg.db('select count(*) from attendance_employees')).toBe(before)
  })

  it('uses independently confirmed email and starts reporting today for a late hire',()=>{
    publish()
    pg.call(submit(125),owner,'anon')
    const hire=accept(load().rows[0].id,pg.db('select current_date-1'))
    expect(()=>save({...hire,verifiedEmail:'wrong@example.test'})).toThrow()
    save({...hire,manager:employee})
    const person=load().rows[0].employee!
    expect(pg.db(`select manager_id from attendance_private.reporting_lines where employee_id='${person}' and effective_date=(now() at time zone 'UTC')::date`)).toBe(employee)
    const user=licenseUuid(850)
    pg.db(`insert into auth.users(id,email,email_confirmed_at) values('${user}','person125@example.test',now())`)
    const claimed=pg.call(`select attendance_request_enrollment('${site}','${branch}','Candidate 125','web')`,user)
    expect(claimed).toBe(person)
    expect(pg.db(`select count(*) from attendance_employees where display_name='Candidate 125'`)).toBe('1')
    expect(pg.db(`select enrollment_state from attendance_employees where id='${person}'`)).toBe('pending')
  })

  it('preserves the original contract source across internal moves',()=>{
    publish()
    const contract=pg.db(`select id from attendance_private.pay_contracts where employee_id='${employee}' limit 1`)
    const effective=pg.db(`select starts from attendance_private.pay_terms where id='${contract}'`)
    const rate=Number(pg.db(`select rate from attendance_private.pay_terms where id='${contract}'`))
    function move(job:string) {
      const id=save({action:'apply',job,name:'Internal',email:'staff@example.test',request:job,resume:'Professional profile'})
      save({action:'offer',id,version:1,starts:effective,expires:load().today,unit:'weekly',rate,currency:'USD'})
      const offer=load().rows.find(r=>r.id===id)!.offer!.id
      save({action:'respond',id,version:2,offer,state:'Accepted'})
      save({action:'hire',mode:'existing',employee,confirmed:true,id,offer,version:3})
      return id
    }
    const first=move(load().jobs[0].id)
    save({action:'contract',id:first,version:4,contract})
    const later=move(save({...opening,internal:true,slug:'next'}))
    expect(()=>save({action:'contract',id:later,version:4,contract})).toThrow()
    expect(call(`recruitment_source('${site}','${employee}','${contract}')`)).toBe(first)
  })

  it('creates and links payroll terms in one commit and rolls back stale or changed requests',()=>{
    publish()
    pg.call(submit(190),owner,'anon')
    const id=load().rows[0].id
    save(accept(id))
    const {employee:person,version}=load().rows[0]
    const terms={starts:load().today,ends:null,rate:3000,rate_unit:'monthly',basis:'fixed',multiplier:1.5,withholding:0,contribution:0,
      type:'Permanent',reason:'Accepted offer',frequency:'monthly',pay_lag:0,attendance_required:false}
    const assign=(v:number,rate=3000)=>call(`recruitment_assign_contract('${site}','${id}',${v},'${person}','${JSON.stringify({...terms,rate})}')`)
    expect(()=>assign(version,3100)).toThrow()
    expect(()=>assign(version-1)).toThrow()
    expect(pg.db(`select count(*) from attendance_private.pay_contracts where employee_id='${person}'`)).toBe('0')
    const contract=assign(version)
    expect(load().rows[0].contract).toBe(contract)
    expect(()=>assign(version)).toThrow()
    expect(pg.db(`select count(*) from attendance_private.pay_contracts where employee_id='${person}'`)).toBe('1')
  })

  it('releases withdrawn slots and preserves an appointment on a rejected reschedule',()=>{
    publish()
    for(const n of [126,127]) pg.call(submit(n),owner,'anon')
    const [a,b]=load().rows
    const starts=new Date(Date.now()+86400000).toISOString()
    const slot={action:'interview',version:1,starts,minutes:30}
    save({...slot,id:a.id})
    save({action:'stage',id:a.id,stage:'Withdrawn',reason:'Candidate request',version:2})
    save({...slot,id:b.id})
    const interview=load().rows.find(r=>r.id===b.id)!.interviews[0].id
    const busy=new Date(Date.now()+2*86400000).toISOString()
    pg.db(`insert into tasks values('${site}','${owner}','meeting','pending','${busy}','{}')`)
    const reschedule={action:'reschedule',id:b.id,version:2,interview,starts:busy}
    expect(()=>save(reschedule)).toThrow()
    expect(load().rows.find(r=>r.id===b.id)?.interviews[0].cancelled).toBe(false)
    save({...reschedule,starts:new Date(Date.now()+3*86400000).toISOString()})
    const latest=load().rows.find(r=>r.id===b.id)!.interviews.find(i=>!i.cancelled)!
    save({action:'cancel_interview',version:3,id:b.id,interview:latest.id})
    expect(load().metrics.scheduled).toBe(0)
  })

  it('withdraws only future contact for one receipt, including after unpublishing, with expiry and safe replay',()=>{
    publish()
    const code=randomBytes(32).toString('hex')
    const submitWithCode=submit(192).replace('true,true)',`true,true,'${code}')`)
    pg.call(submitWithCode,owner,'anon')
    pg.call(submit(193),owner,'anon')
    save({...profile,revision:load().portal!.revision,published:false})
    const withdraw=(key:string)=>pg.call(`select recruitment_withdraw_contact('acme','${key}')`,owner,'anon')
    expect(withdraw(randomBytes(32).toString('hex'))).toBe('f')
    expect(withdraw(code)).toBe('t')
    expect(withdraw(code)).toBe('t')
    expect(load().rows.filter(r=>r.consent)).toHaveLength(1)
    expect(load().counts).toEqual({Applied:2})
    pg.db(`update recruitment_private.receipts set created=now()-interval '31 days'`)
    expect(withdraw(code)).toBe('f')
  })

  it('records consent withdrawal, keeps active evidence and removes closed personal records',()=>{
    publish()
    pg.call(submit(128),owner,'anon')
    const {id}=load().rows[0]
    save({action:'unsubscribe',id,confirmed:true})
    expect(load().rows[0].consent).toBe(false)
    expect(()=>save({action:'forget',id,confirmed:true})).toThrow()
    save({action:'stage',id,stage:'Rejected',version:1,reason:'Closed'})
    save({action:'forget',id,confirmed:true})
    expect(load().rows[0]).toMatchObject({email:'',erased:true,name:'Removed candidate'})
    expect(call(`recruitment_review('${site}','${id}')`)).not.toContain('Private resume')
    pg.call(submit(129,true),owner,'anon')
    pg.db(`update recruitment_private.candidates set created=now()-interval '2 years'`)
    save({action:'purge',confirmed:true})
    expect(load().rows.every(r=>r.erased)).toBe(true)
  })

  it('serializes competing interviews and binds feedback to the interviewer and application',async()=>{
    publish()
    for (const n of [121,122]) pg.call(submit(n),owner,'anon')
    const starts=new Date(Date.now()+86400000).toISOString()
    const results=await Promise.allSettled(load().rows.map(({id})=>pg.concurrent(licenseActor(
      `select ${command({action:'interview',id,version:1,starts})}`,owner))))
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1)
    const row=load().rows.find(r=>r.stage==='Interview')!
    const evaluation={action:'evaluate',id:row.id,version:2,interview:row.interviews[0].id,rating:4,evidence:'Evidence'}
    expect(()=>save(evaluation)).toThrow()
    pg.db(`update recruitment_private.interviews set starts=now()-interval '2 hours',ends=now()-interval '1 hour'`)
    save(evaluation)
    expect(load().rows.find(r=>r.id===row.id)?.interviews[0].rating).toBe(4)
    expect(()=>save(evaluation)).toThrow()
  })

  it('enforces delegated opening, role, assignment, grant expiration and revocation in SQL',()=>{
    const job=publish()
    const another=save({...opening,internal:true,slug:'internal'})
    pg.call(submit(145),owner,'anon')
    const id=load().rows[0].id
    const hidden=save({action:'apply',job:another,name:'Private',email:'hidden@example.test',resume:'Hidden',request:licenseUuid(580)})
    const until=pg.db('select current_date+7')
    pg.db(`insert into site_members(site_id,user_id,name,role,status) values('${site}','${admin}','Reviewer','admin','active');
      create or replace function public.site_user_has_effective_access(uuid,uuid) returns boolean language sql as $$select $1='${site}' and $2='${admin}'$$;`)
    const asMember=(query:string)=>pg.call(`select ${query}`,admin)
    const page=()=>workspace.parse(JSON.parse(asMember(`recruitment_workspace('${site}',1,'','Overview')`)))
    const grant=(role:string)=>save({action:'grant',role,member:admin,jobs:[job],until})
    expect(()=>page()).toThrow()
    grant('recruiter')
    expect(page().rows.map(r=>r.id)).toEqual([id])
    const detail=`recruitment_candidate_detail('${site}','${page().rows[0].candidate}')`
    expect(JSON.parse(asMember(detail)).rows[0].id).toBe(id)
    pg.db(`update site_members set blocked_screens='{hrCandidates}' where site_id='${site}' and user_id='${admin}'`)
    try {expect(()=>asMember(detail)).toThrow()}
    finally {pg.db(`update site_members set blocked_screens='{}' where site_id='${site}' and user_id='${admin}'`)}
    expect(page().jobs.map(r=>r.id)).toEqual([job])
    expect(()=>asMember(`recruitment_review('${site}','${hidden}')`)).toThrow()
    expect(()=>asMember(command({action:'stage',id:hidden,version:1,stage:'Screening'}))).toThrow()
    expect(()=>asMember(command(profile))).toThrow()
    grant('manager')
    expect(()=>asMember(detail)).toThrow()
    expect(page().rows[0].email).toBe('')
    expect(JSON.parse(asMember(`recruitment_review('${site}','${id}')`)).resume).toBe('')
    asMember(command({action:'stage',id,version:1,stage:'Screening'}))
    grant('interviewer')
    expect(page().rows).toEqual([])
    save({action:'interview',id,version:2,interviewer:admin,starts:new Date(Date.now()+86400000).toISOString()})
    expect(page().rows[0]).toMatchObject({id,email:'',offer:null})
    expect(JSON.parse(asMember(`recruitment_review('${site}','${id}')`)).resume).toBe('')
    save({action:'offer',draft:true,id,version:3,starts:until,expires:until,unit:'weekly',rate:300,currency:'USD'})
    expect(page().rows).toEqual([])
    grant('approver')
    const offer=page().rows[0].offer!.id
    asMember(command({action:'approve',id,version:4,offer}))
    expect(()=>asMember(command({action:'send',id,version:5,offer}))).toThrow()
    save({action:'send',id,version:5,offer})
    grant('recruiter')
    expect(page().rows[0].offer).toBeNull()
    expect(JSON.parse(asMember(`recruitment_review('${site}','${id}')`)).versions).toEqual([])
    pg.db(`update recruitment_private.access set until=current_date-1`)
    expect(()=>page()).toThrow()
    grant('manager')
    save({action:'revoke',member:admin})
    expect(()=>page()).toThrow()
    expect(()=>asMember(`recruitment_review('${site}','${id}')`)).toThrow()
  })

  it('scopes the job detail before candidate deduplication, ordering, paging and aggregation',()=>{
    const job=publish()
    pg.call(submit(180),owner,'anon')
    const candidate=load().rows[0].candidate
    const another=save({...opening,slug:'other',internal:true})
    save({action:'apply',candidate,job:another,request:licenseUuid(181),resume:'Separate experience'})
    save({action:'apply',name:'Avery',email:'a@example.test',job,request:licenseUuid(182),resume:'Profile'})
    const detail=(id:string,section:string)=>workspace.parse(JSON.parse(call(`recruitment_workspace('${site}',1,'','${section}',null,null,'${id}','name_asc')`)))
    const candidates=detail(job,'Candidates')
    expect(candidates.rows.map(r=>r.name)).toEqual(['Avery','Candidate 180'])
    expect(candidates.jobs.map(j=>j.id)).toEqual([job])
    expect(candidates.counts).toEqual({Applied:2})
    expect(candidates.metrics.applications).toBe(2)
    expect(detail(another,'Analytics').metrics.applications).toBe(1)
    expect(detail(licenseUuid(676),'Overview')).toMatchObject({jobs:[],rows:[],total:0,counts:{},metrics:{applications:0}})
    expect(load().metrics.applications).toBe(3)
  })

  it('pins publication revisions, filters openings and rejects editing active offers',()=>{
    const id=publish()
    pg.call(submit(146),owner,'anon')
    const before=listing().jobs[0].revision
    save({action:'publish',id,revision:before,state:'Closed'})
    const edit={action:'edit',id,revision:load().jobs[0].revision,title:'New role',slug:'support',department:'Team',branch,capacity:2,location:'Here',description:'New description'}
    save(edit)
    expect(()=>save(edit)).toThrow()
    save({action:'publish',id,revision:load().jobs[0].revision,state:'Open'})
    expect(listing().jobs[0].title).toBe('New role')
    expect(pg.db(`select title from recruitment_private.publications where revision='${before}'`)).toBe('Support')
    expect(JSON.parse(call(`recruitment_workspace('${site}',1,'','Applications','${id}','Screening')`)).total).toBe(0)
    accept(load().rows[0].id)
    save({action:'publish',id,revision:load().jobs[0].revision,state:'Closed'})
    expect(()=>save({...edit,revision:load().jobs[0].revision})).toThrow()
  })

  it('requires a matching live turn and suppresses small assistant cohorts',()=>{
    publish()
    const instance=licenseUuid(503), action=licenseUuid(504), proof=randomBytes(32).toString('hex')
    const details={status:'running',prompt_source:'assistant_route',execution_mode:'direct',lead_bulk_user_session:true,
      assistant_recovery:{respawnCount:0,inFlight:true,execution:{callerSource:'interactive',catalogUserSession:true,executionMode:'direct'}}}
    pg.db(`create schema screen_turn_private;
      create function screen_turn_private.require_native_head(uuid,uuid,timestamptz,boolean) returns void language plpgsql as $$begin
        if $2<>'${action}' then raise insufficient_privilege;end if;end$$;
      create or replace function public.site_user_has_effective_access(uuid,uuid) returns boolean language sql as $$select $1='${site}' and $2='${owner}'$$;
      create function public.read_workspace_screen_scope(uuid) returns jsonb language sql as $$select '{"blocked_screens":[]}'::jsonb$$;
      create table public.remote_instances(id uuid,site_id uuid,user_id uuid,is_archived boolean);
      create table public.instance_logs(id uuid,site_id uuid,user_id uuid,instance_id uuid,created_at timestamptz,log_type text,trusted_user_action boolean,details jsonb);
      insert into remote_instances values('${instance}','${site}','${owner}',false);
      insert into instance_logs values('${action}','${site}','${owner}','${instance}',now(),'user_action',true,
        '${JSON.stringify(details)}'::jsonb || jsonb_build_object('assistant_owner_hash',encode(sha256(convert_to('${proof}','UTF8')),'hex')));`)
    function summary(tool:string,op:string,key=proof,extra={}) {
      return JSON.parse(pg.db(`set role authenticated; set request.jwt.claims='{"sub":"${owner}","role":"authenticated","is_anonymous":false}';
        select recruitment_assistant('${site}','${instance}','${action}','${key}','${tool}','${JSON.stringify({action:op,...extra})}')`))
    }
    expect(()=>summary('hr_jobs','list','invalid')).toThrow()
    expect(summary('hr_jobs','list')).toEqual({count:null})
    for (let n=140;n<145;n++) pg.call(submit(n),owner,'anon')
    expect(summary('hr_applications','stage_counts')).toMatchObject({Applied:5,Hired:null})
    expect(summary('hr_applications','stage_counts',proof,{opening:'support',department:'Team',branch:'Branch'})).toMatchObject({Applied:5})
    expect(summary('hr_applications','stage_counts',proof,{opening:'absent'})).toMatchObject({Applied:null})
    expect(()=>summary('hr_interviews','upcoming',proof,{days:91})).toThrow()
    expect(()=>summary('hr_offers','hire')).toThrow()
    pg.db(`update instance_logs set details='{}'`)
    expect(()=>summary('hr_applications','stage_counts')).toThrow()
  })
})