/** @jest-environment node */
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { actorSql, command, create, denied, hidden, ids, operation, postgresAvailable, snapshot } from './fixture'
import { asRole, attest, attester, attestSql, effects, prepare, useBindingPg } from './binding-fixture'
import { clip, stage } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('attested Canvas replay on separate PostgreSQL backends', () => {
  const pg = useBindingPg(), html = stage(clip), input = {action:'create',title:'Talk',html}
  // Hold the first result *uncommitted* until PG observes the other backend
  // waiting on it. Timing, simultaneous promises or matching outputs alone are insufficient.
  async function overlap(a: string, b: string) {
    const [one,two] = await Promise.all([pg.open(),pg.open()])
    expect(one.pid).not.toBe(two.pid)
    const first = await one.execute(actorSql(`BEGIN; ${a}`))
    const second = two.execute(actorSql(b))
    try { await pg.waitOn(two.pid,one.pid,'advisory') } finally { await one.execute('COMMIT') }
    return [JSON.parse(first),JSON.parse(await second)]
  }
  it('serializes same-key prepare and final replay even on an empty site', async () => {
    const sql = command(301,input), baseline = effects(pg)
    const [a,b] = await overlap(sql,sql)
    const c = prepare(pg,sql,html,input)
    expect(a).toEqual({binding_required:c}); expect(b).toEqual(a)
    expect(pg.rpc(operation(301))).toEqual(hidden)
    expect(effects(pg)).toEqual(baseline)
    expect(pg.db('SELECT count(*) FROM canvas_private.binding_prepares')).toBe('1')
    expect(pg.rpc(command(301,{...input,title:'Other'}))).toEqual(denied('operation_mismatch'))
    const verdict = deriveCanvasBindings(c.html)
    for (const sql of [attestSql(302,c,verdict),attestSql(301,c,verdict,ids.collaborator),attestSql(301,c,verdict,ids.owner,ids.otherSite),
      attestSql(301,{...c,input_hash:'0'.repeat(64)},verdict),attestSql(301,{...c,sha256:'0'.repeat(64)},verdict)]) {
      expect(asRole(pg,attester,sql)).toBe('f')
    }
    expect(prepare(pg,sql,html,input)).toEqual(c)
    attest(pg,301,c); attest(pg,301,c)
    expect(asRole(pg,attester,attestSql(301,c,null))).toBe('f')
    expect(effects(pg)).toEqual(baseline)
    const [saved,replay] = await overlap(sql,sql)
    expect(saved).toMatchObject({saved:true,changed:true,version:1}); expect(replay).toEqual(saved)
    expect(pg.rpc(operation(301))).toEqual(saved); expect(pg.rpc(operation(301),ids.admin)).toEqual(hidden)
    expect(pg.rpc(command(301,{...input,title:'Other'}))).toEqual(denied('operation_mismatch'))
    expect(asRole(pg,attester,attestSql(301,c,verdict))).toBe('f')
    expect(pg.db('SELECT count(*) FROM canvas_private.binding_prepares')).toBe('0')
    expect(effects(pg)).toMatchObject({canvases:1,versions:1,ops:1,operation_count:1,pins:1,jobs:1,layers:1,windows:0,spend:0,debits:0})
  })
  it('identical command bytes under a new operation key require a separate proof, not the previous receipt', () => {
    const first = command(305,input), next = command(306,input)
    const c = prepare(pg,first,html,input); attest(pg,305,c)
    const saved = pg.rpc(first); expect(saved).toMatchObject({version:1,saved:true})
    const d = prepare(pg,next,html,input); expect(d).toEqual(c)
    expect(pg.rpc(operation(306))).toEqual(hidden); expect(pg.rpc(next)).toEqual({binding_required:d})
    expect(effects(pg)).toMatchObject({canvases:1,versions:1,ops:1,pins:1,jobs:1})
    attest(pg,306,d); const branch = pg.rpc(next)
    expect(branch).toMatchObject({saved:true,version:1}); expect(branch.canvas_id).not.toBe(saved.canvas_id)
    expect(pg.rpc(first)).toEqual(saved); expect(pg.rpc(next)).toEqual(branch)
    expect(effects(pg)).toMatchObject({canvases:2,versions:2,ops:2,pins:2,layers:2,jobs:1,windows:0,spend:0,debits:0})
  })

  it('cannot reuse a verdict on another operation; two attested patches off the same base produce only one revision',async () => {
    const {canvas_id:id} = pg.rpc(create(310,'<p>Base 🪷</p>'))
    const patch = (source:string) => ({action:'patch',canvas_id:id,expected_version:1,changes:[{old_text:'<p>Base 🪷</p>',new_text:source}]})
    const other = html.replace('data-in="1000"','data-in="1500"'), one = command(311,patch(html)), two = command(312,patch(other))
    const c = prepare(pg,one,html,patch(html)); attest(pg,311,c)
    const d = prepare(pg,two,other,patch(other))
    expect(asRole(pg,attester,attestSql(312,c,deriveCanvasBindings(c.html)))).toBe('f')
    expect(pg.rpc(two)).toEqual({binding_required:d}); attest(pg,312,d)
    const [saved,conflict] = await overlap(one,two)
    expect(saved).toMatchObject({saved:true,canvas_id:id,version:2}); expect(conflict).toEqual({error:{code:'version_conflict',current_version:2}})
    expect(pg.rpc(snapshot(id))).toMatchObject({head_version:2,html})
    expect(effects(pg)).toMatchObject({canvases:1,versions:2,ops:3,jobs:1,layers:1,pins:1,windows:0,debits:0})
    expect(pg.rpc(command(313,{action:'rename',canvas_id:id,expected_version:2,title:'Later'})).version).toBe(3)
    expect(pg.rpc(operation(312))).toEqual(conflict); expect(pg.rpc(two)).toEqual(conflict); expect(pg.rpc(one)).toEqual(saved)
  })
})
