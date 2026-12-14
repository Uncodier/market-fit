/** @jest-environment node */
import { CanvasBindingError, deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { command, create, denied, hidden, ids, operation, postgresAvailable, snapshot, uuid } from './fixture'
import { admitCanvasTurn, asRole, attest, attester, attestSql, effects, prepare, screenWrite, sourceProof, useBindingPg, worker } from './binding-fixture'
import { assets, clip, hash, inert, stage } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('C13 admission and least privilege on PostgreSQL', () => {
  const pg = useBindingPg(), html = stage(clip), input = {action:'create',title:'Talk',html}
  const pending = () => Number(pg.db('SELECT count(*) FROM canvas_private.binding_prepares'))
  it('reconciles a parser rejection without a partial pin; purely inert markers give a successful empty manifest', () => {
    // A valid layer precedes a marker that cannot belong to a rendered layer.
    const source = stage(clip+`<template><video data-asset-id="${assets.decoy.id}"></video></template>`)
    const bad = {...input,html:source}, sql = command(201,bad), baseline = effects(pg), c = prepare(pg,sql,source,bad)
    expect(()=>deriveCanvasBindings(c.html)).toThrow(CanvasBindingError)
    expect(asRole(pg,attester,attestSql(201,c,null))).toBe('t'); expect(effects(pg)).toEqual(baseline)
    for (const read of [sql,operation(201),sql]) expect(pg.rpc(read)).toEqual(denied('invalid_binding'))
    expect(pending()).toBe(0); expect(effects(pg)).toEqual({...baseline,ops:1,usage:1,operation_count:1})
    const only = {...input,html:`<!doctype html><head>${inert}</head><body>data-asset-id<section id="a" id="b">`}, clean = command(202,only)
    const empty = prepare(pg,clean,only.html,only); expect(deriveCanvasBindings(empty.html)).toEqual([]); attest(pg,202,empty)
    const saved = pg.rpc(clean); expect(saved).toMatchObject({saved:true,version:1})
    expect(pg.rpc(snapshot(saved.canvas_id))).toMatchObject({html:only.html,sha256:hash(only.html)})
    expect(effects(pg)).toMatchObject({canvases:1,versions:1,ops:2,pins:0,layers:0,jobs:0,windows:0,spend:0,debits:0})
  })
  it('an expired positive proof is not a write; re-prepare requires another live verdict', () => {
    const sql = command(210,input), c = prepare(pg,sql,html,input), baseline = effects(pg)
    attest(pg,210,c)
    pg.db(`UPDATE canvas_private.binding_prepares SET expires_at=now()-interval '1 second' WHERE operation_id='${uuid(210)}'`)
    expect(asRole(pg,attester,attestSql(210,c,deriveCanvasBindings(c.html)))).toBe('f')
    expect(prepare(pg,sql,html,input)).toEqual(c); expect(pg.rpc(operation(210))).toEqual(hidden)
    expect(pg.db(`SELECT bindings IS NULL FROM canvas_private.binding_prepares WHERE operation_id='${uuid(210)}'`)).toBe('t')
    expect(effects(pg)).toEqual(baseline); attest(pg,210,c); expect(pg.rpc(sql)).toMatchObject({saved:true,version:1})
  })
  it('rejects direct metadata and unauthorized attestation or ledger writes even with an outstanding prepare', () => {
    const baseline = effects(pg), sql = command(220,input), c = prepare(pg,sql,html,input)
    const rows = deriveCanvasBindings(c.html), proof = attestSql(220,c,rows)
    for (const role of ['anon','authenticated','service_role',worker]) expect(()=>asRole(pg,role,proof)).toThrow(/42501/)
    for (const role of ['anon','authenticated','service_role',worker,attester]) {
      for (const query of ['SELECT bindings FROM canvas_private.binding_prepares',
        'UPDATE canvas_private.binding_prepares SET bindings=NULL WHERE false',
        'DELETE FROM canvas_private.canvas_revision_assets WHERE false',
        'UPDATE canvas_private.media_policies SET daily_windows=1 WHERE false']) expect(()=>asRole(pg,role,query)).toThrow(/42501/)
    }
    for (const role of [attester,worker,'anon','service_role']) expect(()=>asRole(pg,role,sql)).toThrow(/42501/)
    expect(pg.db(`SELECT NOT (rolcanlogin OR rolbypassrls OR rolsuper OR rolinherit OR rolcreaterole) FROM pg_roles WHERE rolname='${attester}'`)).toBe('t')
    expect(pg.db(`SELECT pg_has_role('authenticated','${attester}','MEMBER'),pg_has_role('${attester}','authenticated','MEMBER')`)).toBe('f|f')
    for (const field of [{bindings:rows},{manifest:rows},{producer:'agent'},{sha256:c.sha256},{input_hash:c.input_hash}])
      expect(pg.rpc(command(220,{...input,...field}))).toEqual(denied('invalid_input'))
    for (const wrong of [[{...rows[0],object_key:assets.video.key}],[{...rows[0],kind:'markup'}],{bindings:rows}])
      expect(asRole(pg,attester,attestSql(220,c,wrong))).toBe('f')
    expect(pg.rpc(sql)).toEqual({binding_required:c}); expect(pg.rpc(operation(220))).toEqual(hidden)
    expect(pending()).toBe(1); expect(effects(pg)).toEqual(baseline)
  })

  it('does not grant admission when a caller loses site access or the exact base revision becomes unreadable', () => {
    const base = 'visible base', id = pg.rpc(create(230,base)).canvas_id
    const patch = {action:'patch',canvas_id:id,expected_version:1,changes:[{old_text:base,new_text:html}]}
    const sql = command(231,patch), baseline = effects(pg)
    for (const actor of [ids.foreign,ids.marketing]) expect(pg.rpc(sql,actor)).toEqual(denied('forbidden'))
    expect(pending()).toBe(0)
    const c = prepare(pg,sql,html,patch), proof = attestSql(231,c,deriveCanvasBindings(c.html)); expect(asRole(pg,attester,proof)).toBe('t')
    pg.db(`UPDATE canvas_site_features SET editor_enabled=false`)
    expect(pg.rpc(sql)).toEqual(denied('forbidden')); expect(effects(pg)).toEqual(baseline)
    pg.enable(); pg.db(`CREATE POLICY version_withdrawn ON canvas_versions AS RESTRICTIVE FOR SELECT TO authenticated
      USING (canvas_id<>'${id}' OR version<>1)`)
    expect(pg.rpc(snapshot(id))).toEqual(hidden); expect(pg.rpc(sql)).toEqual(hidden)
    expect(asRole(pg,attester,proof)).toBe('f'); expect(pending()).toBe(0)
    expect(effects(pg)).toEqual({...baseline,ops:2,operation_count:2})
  })

  it.each(['no byte proof','wrong catalog path','asset no longer visible','changed Storage generation','wrong kind'])(
    'rolls back *all* pins and jobs if a later source fails: %s', failure => {
      const {video,audio} = assets
      const source = stage(clip+`<div class="cv-layer cv-audio" data-layer-id="last" data-asset-id="${failure==='wrong kind'?video.id:audio.id}"></div>`)
      const cmd = {...input,html:source}, sql = command(240,cmd), baseline = effects(pg), c = prepare(pg,sql,source,cmd)
      attest(pg,240,c)
      if (failure==='no byte proof') pg.db(`DELETE FROM canvas_private.verified_sources WHERE asset_id='${audio.id}'`)
      if (failure==='wrong catalog path') pg.db(`UPDATE assets SET file_path='canvas-sources/${video.key}' WHERE id='${audio.id}'`)
      if (failure==='asset no longer visible') pg.db(`CREATE POLICY asset_withdrawn ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>'${audio.id}')`)
      if (failure==='changed Storage generation') pg.db(`UPDATE storage.objects SET version='next' WHERE id='${audio.object}'`)
      if (failure==='changed Storage generation' || failure==='wrong catalog path') expect(asRole(pg,attester,sourceProof(audio))).toBe('f')
      expect(pg.rpc(sql)).toEqual(denied('asset_unavailable')); expect(pg.rpc(operation(240))).toEqual(denied('asset_unavailable'))
      expect(pg.rpc(sql)).toEqual(denied('asset_unavailable')); expect(asRole(pg,worker,'SELECT canvas_media_claim()')).toBe('')
      expect(effects(pg)).toEqual({...baseline,ops:1,usage:1,operation_count:1}); expect(pending()).toBe(0)
    })

  it('does not finalize an expired scoped turn using a live positive parser verdict', () => {
    const id = pg.rpc(create(250,'Plain')).canvas_id, request = uuid(251), owner = 'only-this-turn'
    admitCanvasTurn(pg,id,1,request,owner)
    const cmd = {action:'replace',canvas_id:id,expected_version:1,html}, sql = screenWrite(request,252,cmd,owner)
    const baseline = effects(pg), c = prepare(pg,sql,html,cmd,request); attest(pg,252,c)
    expect(()=>pg.call(sql.replace(`'${owner}'`,"'not-the-executor'"))).toThrow(/42501/)
    pg.db(`UPDATE screen_turn_private.turns SET started_at=now()-interval '6 minutes' WHERE request_id='${request}'`)
    expect(()=>pg.call(sql)).toThrow(/42501/); expect(pg.rpc(operation(252))).toEqual(hidden)
    expect(pg.rpc(snapshot(id))).toMatchObject({head_version:1,html:'Plain'}); expect(effects(pg)).toEqual(baseline)
  })
})
