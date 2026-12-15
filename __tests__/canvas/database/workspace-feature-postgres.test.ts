/** @jest-environment node */
import { canvasDatabase, ids, postgresAvailable, site } from './fixture'
import { migration } from '../../security/isolated-postgres'

const db = canvasDatabase()
;(postgresAvailable ? describe : describe.skip)('Canvas flags in the existing actor-bound workspace scope', () => {
  beforeAll(() => {
    db.start(); db.setup()
    const loc = migration('20261020030000_location_enforcement_scope.sql')
    const at = loc.indexOf('CREATE FUNCTION public.current_user_has_location_restrictions()')
    if (at < 0) throw Error('Missing location scope fixture')
    db.db(loc.slice(at, loc.indexOf('$$;', at) + 3))
    db.db(migration('20261123233000_workspace_screen_scope.sql'))
    db.db(migration('20261210012000_canvas_workspace_scope.sql'))
    // Install the real role, private rollout helper and public grants together;
    // do not run the workspace projection as a superuser-owned function stub.
    db.db(`CREATE TABLE remote_instances(id uuid PRIMARY KEY);
      CREATE TABLE instance_nodes(id uuid PRIMARY KEY,type text,updated_at timestamptz);
      CREATE TABLE instance_logs(log_type text,trusted_user_action boolean,details jsonb);
      CREATE TABLE assets(id uuid PRIMARY KEY,site_id uuid);`)
    db.db(migration('20261210013000_screen_assistant_admission.sql'))
    db.db(migration('20261210023000_canvas_assistant_navigation_scope.sql'))
  })
  afterAll(() => db.stop())
  it('projects rollout and block together without upgrading the caller or leaking the foreign workspace', () => {
    const read = `SELECT public.read_workspace_screen_scope('${site}')`
    expect(db.rpc(read)).toMatchObject({actor_id:ids.owner,canvas_features:{editor:false,assistant:false,media:false}})
    db.enable()
    expect(db.rpc(read)).toMatchObject({actor_id:ids.owner,canvas_features:{editor:true,assistant:true,media:true}})
    db.db(`UPDATE site_members SET blocked_screens=ARRAY['canvases'] WHERE user_id='${ids.collaborator}'`)
    expect(db.rpc(read,ids.collaborator)).toMatchObject({blocked_screens:['canvases'],canvas_features:{editor:false,assistant:false,media:false}})
    expect(db.call(read,ids.foreign)).toBe('')
    expect(() => db.call(read,ids.owner,'anon')).toThrow()
  })
  it('can offer the Assets assistant without granting Canvas access', () => {
    db.enable()
    db.db(`UPDATE canvas_site_features SET editor_enabled=false,assistant_enabled=true WHERE site_id='${site}';
      UPDATE site_members SET blocked_screens=ARRAY['canvases'] WHERE user_id='${ids.collaborator}'`)
    const read=`SELECT public.read_workspace_screen_scope('${site}')`
    expect(db.rpc(read,ids.collaborator)).toMatchObject({screen_assistant:true,canvas_features:{editor:false,assistant:false}})
    db.db(`UPDATE site_members SET blocked_screens=ARRAY['robots'] WHERE user_id='${ids.collaborator}'`)
    expect(db.rpc(read,ids.collaborator).screen_assistant).toBe(false)
    expect(db.call(read,ids.foreign)).toBe('')
  })
})