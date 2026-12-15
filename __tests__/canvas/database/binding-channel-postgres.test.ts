/** @jest-environment node */
import { command, create, denied, history, postgresAvailable, site, uuid } from './fixture'
import { admitCanvasTurn, asRole, attest, attester, attestSql, effects, prepare, screenWrite, useBindingPg, worker } from './binding-fixture'
import { clip, stage } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('Canvas writer provenance on PostgreSQL', () => {
  const pg = useBindingPg(), html = stage(clip), mismatch = denied('operation_mismatch')
  function writers() {
    const id = pg.rpc(create(700,'Base')).canvas_id, owner = 'synthetic-screen-executor', key = 701
    const request = uuid(702), other = uuid(703)
    for (const req of [request,other]) admitCanvasTurn(pg,id,1,req,owner)
    const input = {action:'replace',canvas_id:id,expected_version:1,html}
    const screen = (req = request, step = 1) => screenWrite(req,key,input,owner,step)
    const receipt = (req:string) => pg.rpc(`SELECT public.inspect_screen_turn('${site}','${req}')`).receipt
    return {id,key,input,request,other,editor:command(key,input),screen,receipt}
  }

  it('only the editor may complete its prepare; even a valid turn cannot adopt the resulting editor receipt', () => {
    const w = writers(), before = effects(pg), c = prepare(pg,w.editor,html,w.input)
    attest(pg,w.key,c)
    expect(pg.rpc(w.screen())).toEqual(mismatch); expect(effects(pg)).toEqual(before)
    const saved = pg.rpc(w.editor); expect(saved).toMatchObject({saved:true,changed:true,version:2})
    expect(pg.rpc(w.screen())).toEqual(mismatch); expect(w.receipt(w.request)).toBeNull()
    expect(pg.rpc(w.editor)).toEqual(saved); expect(pg.rpc(history(w.id)).items[0].producer).toBe('editor')
    expect(effects(pg)).toMatchObject({screen:0,versions:2,ops:2,pins:1,jobs:1,windows:0,debits:0})
  })

  it('only the admitted request and step may consume an agent verdict or replay its receipt', () => {
    const w = writers(), sql = w.screen(), before = effects(pg)
    const c = prepare(pg,sql,html,w.input,w.request); attest(pg,w.key,c)
    for (const other of [w.editor,w.screen(w.other),w.screen(w.request,2)]) expect(pg.rpc(other)).toEqual(mismatch)
    expect(effects(pg)).toEqual(before)
    const saved = pg.rpc(sql); expect(saved).toMatchObject({saved:true,changed:true,version:2})
    expect(pg.rpc(w.editor)).toEqual(mismatch); expect(pg.rpc(w.screen(w.other))).toEqual(mismatch)
    expect(pg.rpc(sql)).toEqual(saved); expect(w.receipt(w.request)).toEqual(saved); expect(w.receipt(w.other)).toBeNull()
    expect(pg.rpc(history(w.id)).items[0].producer).toBe('agent')
    expect(effects(pg)).toMatchObject({screen:1,versions:2,ops:2,pins:1,jobs:1,windows:0,debits:0})
  })

  it('a no-op receipt belongs to its verified step, not merely to the unchanged revision', () => {
    const w = writers(), noop = {...w.input,html:'Base'}
    const sql = screenWrite(w.request,w.key,noop,'synthetic-screen-executor')
    const saved = pg.rpc(sql); expect(saved).toMatchObject({saved:true,changed:false,version:1})
    expect(pg.rpc(screenWrite(w.request,w.key,noop,'synthetic-screen-executor',2))).toEqual(mismatch)
    expect(pg.rpc(command(w.key,noop))).toEqual(mismatch); expect(pg.rpc(sql)).toEqual(saved)
    expect(pg.rpc(history(w.id)).items[0].producer).toBe('editor')
    expect(effects(pg)).toMatchObject({screen:1,versions:1,ops:2,pins:0,jobs:0})
  })

  it('keeps both internal writers and the exact-version RLS predicate off the client roles', () => {
    const execute = 'canvas_private.execute_command(uuid,uuid,jsonb,uuid,integer)'
    const apply = 'canvas_private.apply_command(uuid,uuid,bytea,jsonb,text)'
    const visible = 'canvas_private.revision_visible(uuid,uuid,integer)'
    const scoped = 'public.write_screen_canvas(uuid,uuid,integer,uuid,jsonb,text)'
    const canCall = (role:string,fn:string) => pg.db(`SELECT has_function_privilege('${role}','${fn}','EXECUTE')`)
    for (const role of ['authenticated','anon','service_role',worker,attester]) {
      for (const fn of [execute,apply,visible]) expect(canCall(role,fn)).toBe('f')
    }
    expect(canCall('screen_turn_runtime',execute)).toBe('t'); expect(canCall('screen_turn_runtime',apply)).toBe('f')
    expect(canCall('service_role',scoped)).toBe('f')
    expect(pg.db(`SELECT pg_has_role('authenticator','screen_turn_runtime','MEMBER'),pg_has_role('authenticated','screen_turn_runtime','MEMBER')`)).toBe('f|f')
    for (const [fn,owner] of [[visible,'canvas_source_reader'],[scoped,'screen_turn_runtime']]) {
      expect(pg.db(`SELECT r.rolname, r.rolcanlogin OR r.rolsuper OR r.rolbypassrls, p.prosecdef, 'row_security=on'=ANY(p.proconfig)
        FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='${fn}'::regprocedure`)).toBe(`${owner}|f|t|t`)
    }
    expect(pg.db(`SELECT pg_has_role('canvas_source_reader','authenticated','USAGE'),
      EXISTS (SELECT FROM pg_class WHERE oid IN ('public.canvases'::regclass,'public.canvas_versions'::regclass)
        AND pg_has_role('canvas_source_reader',relowner,'USAGE'))`)).toBe('t|f')
  })

  it('rejects delayed verdicts when an expired key is re-prepared on another channel, request or step', () => {
    const w = writers(), before = effects(pg)
    const expire = () => pg.db(`UPDATE canvas_private.binding_prepares SET expires_at=clock_timestamp()-interval '1 second'
      WHERE operation_id='${uuid(w.key)}'`)
    let prior = prepare(pg,w.editor,html,w.input)
    for (const [req,step] of [[w.request,1],[w.request,2],[w.other,2]] as const) {
      attest(pg,w.key,prior); expire()
      const sql = w.screen(req,step), current = prepare(pg,sql,html,w.input,req,step)
      expect(current.sha256).toBe(prior.sha256); expect(current.input_hash).not.toBe(prior.input_hash)
      expect(asRole(pg,attester,attestSql(w.key,prior,null))).toBe('f')
      expect(pg.rpc(sql)).toEqual({binding_required:current}); expect(effects(pg)).toEqual(before)
      prior = current
    }
    attest(pg,w.key,prior); const saved = pg.rpc(w.screen(w.other,2))
    expect(saved).toMatchObject({saved:true,changed:true,version:2}); expect(w.receipt(w.other)).toEqual(saved)
    expect(w.receipt(w.request)).toBeNull(); expect(effects(pg)).toMatchObject({screen:1,versions:2,ops:2})
  })
})
