/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { command, create, denied, ids, postgresAvailable, site, uuid } from './fixture'
import { attest, effects, prepare, useBindingPg } from './binding-fixture'
import { editorScene } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('Canvas editor without workspace enrollment', () => {
  const pg = useBindingPg()
  const flags = (s = site) => `SELECT public.read_canvas_features('${s}')`
  const editorOnly = { editor: true, assistant: false, media: false }
  beforeEach(() => {
    pg.db(migration('20261211021000_canvas_editor_general_availability.sql'))
    pg.db('DELETE FROM public.canvas_site_features')
  })

  it('opens existing and new workspaces without optional settings or charges', () => {
    expect(pg.rpc(`SELECT public.read_workspace_screen_scope('${site}')`).canvas_features).toEqual(editorOnly)
    const fresh = uuid(909)
    pg.db(`INSERT INTO sites(id,user_id) VALUES ('${fresh}','${ids.owner}')`)
    expect(pg.rpc(flags(fresh))).toEqual(editorOnly)
    expect(pg.rpc(command(911,{ action: 'create', title: 'New workspace', html: '<p>First</p>' },fresh))).toMatchObject({ saved: true })
    const html = editorScene(), input = { action: 'create', title: 'Bindings', html }, sql = command(912,input)
    const challenge = prepare(pg,sql,html,input)
    attest(pg,912,challenge)
    expect(pg.rpc(sql)).toMatchObject({ saved: true })
    expect(effects(pg)).toMatchObject({ jobs: 0, debits: 0 })
    expect(pg.db('SELECT count(*) FROM public.canvas_site_features')).toBe('0')
  })

  it('loads admin scope without exposing the internal license predicate to the runtime', () => {
    const scope = `SELECT public.read_workspace_screen_scope('${site}')`
    const license = 'public.site_member_has_effective_license(uuid)'
    pg.db(`REVOKE ALL ON FUNCTION ${license} FROM PUBLIC,anon,authenticated,service_role`)
    expect(() => pg.rpc(scope,ids.admin)).toThrow(/permission denied for function site_member_has_effective_license/)
    pg.db(migration('20261211023000_screen_scope_private_license_check.sql'))
    expect(pg.rpc(scope,ids.admin)).toMatchObject({role:'admin',canvas_features:editorOnly,screen_assistant:false})
    pg.enable()
    expect(pg.rpc(scope,ids.admin).screen_assistant).toBe(true)
    expect(pg.call(scope,ids.foreign)).toBe('')
    expect(pg.db(`SELECT has_function_privilege('screen_turn_runtime','${license}','EXECUTE'),
      has_function_privilege('authenticated','${license}','EXECUTE')`)).toBe('f|f')
  })

  it('ignores the old editor switch but preserves tenant, screen and action permissions', () => {
    pg.db(`INSERT INTO canvas_site_features(site_id,editor_enabled) VALUES ('${site}',false)`)
    expect(pg.rpc(flags())).toEqual(editorOnly)
    expect(pg.rpc(create(913))).toMatchObject({ saved: true })
    pg.db(`UPDATE site_members SET blocked_screens=ARRAY['canvases'] WHERE user_id='${ids.collaborator}'`)
    for (const actor of [ids.foreign,ids.collaborator,ids.inactive]) {
      expect(pg.rpc(flags(),actor)).toEqual({ editor: false, assistant: false, media: false })
      expect(pg.rpc(create(914),actor)).toEqual(denied('forbidden'))
    }
    expect(() => pg.call(flags(),ids.owner,'anon')).toThrow(/permission denied/)
  })
})