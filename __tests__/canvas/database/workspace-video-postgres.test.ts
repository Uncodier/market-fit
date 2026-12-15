/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { assets, stage } from './binding-scene'
import { effects, useBindingPg } from './binding-fixture'
import { actorSql, command, denied, ids, postgresAvailable, site, snapshot } from './fixture'

const video = assets.video
const list = (values: string[] = [video.id], tenant = site) =>
  `SELECT public.canvas_workspace_videos('${tenant}', ARRAY[${values.map(id => `'${id}'`).join(',')}]::uuid[])`

;(postgresAvailable ? describe : describe.skip)('Workspace video playback without source or binding attestation', () => {
  const pg = useBindingPg()
  beforeEach(() => {
    pg.db(migration('20261211021000_canvas_editor_general_availability.sql'))
    pg.db(migration('20261211023000_screen_scope_private_license_check.sql'))
    pg.db(migration('20261214220000_canvas_workspace_videos.sql'))
    pg.db(migration('20261215004000_canvas_source_confirmation_lookup.sql'))
    // Only the authenticated user's private Storage upload exists. No trusted source or rollout.
    pg.db('DELETE FROM canvas_private.verified_sources; DELETE FROM public.canvas_site_features')
  })

  it('saves, trims and reopens the same playback-only video without preparing a proof or creating a job', () => {
    const html = stage(`<div class="cv-layer cv-video" data-layer-id="tour" data-in="0" data-out="4000" data-workspace-video="${video.id}:${video.digest}"></div>`)
    const created = pg.rpc(command(901, {action:'create', title:'Workspace clip', html}))
    expect(created).toMatchObject({saved:true, version:1})
    expect(pg.rpc(snapshot(created.canvas_id, 1))).toMatchObject({html})
    const trimmed = html.replace('data-in="0"', 'data-in="500"')
    expect(pg.rpc(command(902, {action:'replace', canvas_id:created.canvas_id, expected_version:1, html:trimmed}))).toMatchObject({saved:true, version:2})
    expect(pg.rpc(snapshot(created.canvas_id, 2))).toMatchObject({html:trimmed})
    expect(pg.rpc(command(903, {action:'replace', canvas_id:created.canvas_id, expected_version:2, html}), ids.marketing)).toEqual(denied('forbidden'))
    expect(pg.rpc(list())).toEqual([{id:video.id, digest:video.digest, mime:video.mime, bytes:video.bytes, object_id:video.object, object_version:video.generation}])
    expect(effects(pg)).toMatchObject({pins:0, jobs:0, versions:2, debits:0})
    expect(pg.db('SELECT (SELECT count(*) FROM canvas_private.source_prepares), (SELECT count(*) FROM canvas_private.binding_prepares)')).toBe('0|0')
  })

  it('returns only bounded, completed, visible, site-scoped private MP4/WebM objects', () => {
    expect(pg.rpc(list([assets.font.id, video.id, video.id]))).toHaveLength(1)
    expect(pg.rpc(list(Array(25).fill(video.id)))).toEqual([])
    expect(pg.rpc(list([]))).toEqual([])
    expect(pg.rpc(list([video.id], ids.otherSite))).toEqual([])
    expect(pg.rpc(list(), ids.foreign)).toEqual([])
    expect(pg.rpc(list(), ids.collaborator)).toEqual([])
    for (const role of ['anon','service_role','canvas_source_attester','canvas_media_worker']) {
      expect(() => pg.call(list(), ids.owner, role)).toThrow(/42501/)
    }
    pg.db(`CREATE POLICY fixture_shared_assets ON assets FOR SELECT TO authenticated USING (true)`)
    expect(pg.rpc(list(),ids.marketing)).toHaveLength(1)
    expect(pg.call(`SELECT canvas_private.source_access('${site}','insert')`,ids.marketing)).toBe('f')
    for (const screen of ['assets','canvases']) {
      pg.db(`UPDATE site_members SET blocked_screens=ARRAY['${screen}'] WHERE user_id='${ids.marketing}'`)
      expect(pg.rpc(list(),ids.marketing)).toEqual([])
    }
    pg.db(`CREATE POLICY fixture_hidden_obj ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>'${video.object}')`)
    expect(pg.rpc(list())).toEqual([])
    pg.db(`DROP POLICY fixture_hidden_obj ON storage.objects; UPDATE storage.objects SET owner_id='${ids.collaborator}' WHERE id='${video.object}'`)
    expect(pg.rpc(list())).toEqual([])
    pg.db(`UPDATE storage.objects SET owner_id='${ids.owner}',is_delete_marker=true WHERE id='${video.object}'`)
    expect(pg.rpc(list())).toEqual([])
    pg.db(`UPDATE storage.objects SET is_delete_marker=false,metadata=jsonb_set(metadata,'{size}','16777217') WHERE id='${video.object}';
      UPDATE public.assets SET file_size=16777217 WHERE id='${video.id}'`)
    expect(pg.rpc(list())).toEqual([])
  })

  it('derives a key only from this private asset and the exact bucket prefix', () => {
    for (const path of [`other--sources/${video.key}`, `canvas-sources/${assets.decoy.key}`]) {
      pg.db(`UPDATE assets SET file_path='${path}' WHERE id='${video.id}'`)
      expect(pg.rpc(list())).toEqual([])
    }
    pg.db(`UPDATE assets SET file_path='canvas-sources/${video.key}' WHERE id='${video.id}';
      UPDATE storage.objects SET archived_at=now() WHERE id='${video.object}'`)
    expect(pg.rpc(list())).toEqual([])
  })

  it('confirms one exact Storage key without scanning other uploads or projecting navigation features', () => {
    pg.db(`INSERT INTO storage.objects(bucket_id,name,metadata,version)
      SELECT 'canvas-sources','${site}/'||gen_random_uuid()||'/${video.digest}.mp4',
        '{"size":${video.bytes},"mimetype":"video/mp4"}'::jsonb,'v1' FROM generate_series(1,256);
      CREATE UNIQUE INDEX idx_objects_current_version ON storage.objects(bucket_id,name COLLATE "C") WHERE archived_at IS NULL;
      ANALYZE storage.objects; ANALYZE public.assets;`)
    const [receipt, counters] = pg.db(`BEGIN; SET LOCAL track_functions='all'; ${actorSql(list())}; RESET ROLE;
      SELECT jsonb_build_object('objects', (SELECT seq_tup_read+idx_tup_fetch FROM pg_stat_xact_user_tables
          WHERE relid='storage.objects'::regclass), 'navigation', coalesce((SELECT calls FROM pg_stat_xact_user_functions
          WHERE funcid='public.read_workspace_screen_scope(uuid)'::regprocedure),0)); ROLLBACK;`).split('\n')
    expect(JSON.parse(receipt)).toEqual([expect.objectContaining({ id:video.id, object_id:video.object, digest:video.digest })])
    expect(JSON.parse(counters)).toEqual({ objects:1, navigation:0 })
  })
})