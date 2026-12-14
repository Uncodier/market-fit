/** @jest-environment node */
import { command, denied, operation, postgresAvailable, site, uuid } from './fixture'
import { effects, installBindings, screenWrite, useBindingPg } from './binding-fixture'
import { hash } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('Canvas receipt replay across the C13 upgrade', () => {
  const pg = useBindingPg({beforeUpgrade:true}), owner = 'fixture-executor'
  const mismatch = denied('operation_mismatch')
  const input = {action:'create', title:'Legacy', html:'<p>Saved 🪷</p>\r\n'}
  function admit(key: number) {
    const request = uuid(key)
    expect(pg.rpc(`SELECT public.admit_screen_turn('${site}',NULL,NULL,'${request}','collection','${site}',NULL,false,
      '${hash(request)}','${hash(owner)}','{}'::uuid[],NULL,NULL)`)).toEqual({replayed:false,instance_id:expect.any(String)})
    return request
  }
  // Compare the actual hashes, outcomes and effect owners too: a replay must
  // not rewrite an old receipt or move an effect while leaving counts unchanged.
  const state = () => ({counts:effects(pg), journal:pg.db('SELECT to_jsonb(o) FROM public.canvas_operations o ORDER BY operation_id'),
    links:pg.db('SELECT to_jsonb(e) FROM screen_turn_private.effects e ORDER BY operation_id')})
  const noPrepare = () => expect(pg.db('SELECT count(*) FROM canvas_private.binding_prepares')).toBe('0')

  it('replays an exact editor save, rejects changed input, and does not promote it into an old or new turn', () => {
    const key = 801, oldTurn = admit(802), saved = pg.rpc(command(key,input))
    expect(saved).toMatchObject({saved:true,changed:true,version:1})
    const before = state()
    installBindings(pg)
    const newTurn = admit(803)
    expect(pg.rpc(command(key,{html:input.html, title:input.title, action:input.action}))).toEqual(saved)
    expect(pg.rpc(command(key,{...input,html:input.html.trimEnd()}))).toEqual(mismatch)
    for (const req of [oldTurn,newTurn]) {
      expect(pg.rpc(screenWrite(req,key,input,owner))).toEqual(mismatch)
      expect(pg.rpc(`SELECT public.inspect_screen_turn('${site}','${req}')`).receipt).toBeNull()
    }
    expect(pg.rpc(operation(key))).toEqual(saved)
    expect(state()).toEqual(before); noPrepare()
  })

  it('uses the immutable linked request and step for both changed and no-op legacy agent successes', () => {
    const req = admit(810), other = admit(811), key = 812
    const original = screenWrite(req,key,input,owner), saved = pg.rpc(original)
    expect(saved).toMatchObject({saved:true,changed:true,version:1})
    const same = {action:'replace',canvas_id:saved.canvas_id,expected_version:1,html:input.html}
    const noop = screenWrite(req,813,same,owner,2), unchanged = pg.rpc(noop)
    expect(unchanged).toMatchObject({saved:true,changed:false,version:1})
    const before = state()
    installBindings(pg)
    expect(pg.rpc(original)).toEqual(saved); expect(pg.rpc(noop)).toEqual(unchanged)
    for (const sql of [command(key,input), command(813,same), screenWrite(other,key,input,owner),
      screenWrite(req,813,same,owner,3), screenWrite(req,key,{...input,title:'Different'},owner)]) {
      expect(pg.rpc(sql)).toEqual(mismatch)
    }
    expect(state()).toEqual(before); noPrepare()
    // The same pre-upgrade scopes cannot adopt fresh editor receipts either.
    expect(pg.rpc(command(814,input))).toMatchObject({saved:true})
    const afterEditor = state()
    expect(pg.rpc(screenWrite(req,814,input,owner,3))).toEqual(mismatch)
    expect(pg.rpc(screenWrite(other,814,input,owner))).toEqual(mismatch)
    expect(state()).toEqual(afterEditor)
  })

  it('permits an exact editor read of an unattributed legacy failure, not a scoped replay', () => {
    const req = admit(820), key = 822, id = pg.rpc(command(821,input)).canvas_id
    const patch = {action:'patch',canvas_id:id,expected_version:1,changes:[{old_text:'absent',new_text:'new'}]}
    const scoped = screenWrite(req,key,patch,owner), failed = pg.rpc(scoped)
    expect(failed).toEqual(denied('patch_conflict')); expect(effects(pg).screen).toBe(0)
    const before = state()
    installBindings(pg)
    expect(pg.rpc(scoped)).toEqual(mismatch); expect(pg.rpc(command(key,patch))).toEqual(failed)
    expect(pg.rpc(operation(key))).toEqual(failed); expect(pg.rpc(command(key,{...patch,expected_version:2}))).toEqual(mismatch)
    expect(state()).toEqual(before); noPrepare()
    // A post-upgrade failure has a verified channel even without a saved effect.
    const fresh = screenWrite(req,823,patch,owner)
    expect(pg.rpc(fresh)).toEqual(failed)
    const afterFailure = state()
    expect(pg.rpc(command(823,patch))).toEqual(mismatch); expect(pg.rpc(fresh)).toEqual(failed)
    expect(state()).toEqual(afterFailure)
  })
})
