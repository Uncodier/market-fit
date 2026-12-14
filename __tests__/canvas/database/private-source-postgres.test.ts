/** @jest-environment node */
import { canvasDatabase, ids, postgresAvailable, site, uuid } from './fixture'
import { migration } from '../../security/isolated-postgres'

const pg=canvasDatabase(),asset=uuid(730),digest='ab'.repeat(32),key=`${site}/${asset}/${digest}.mp4`
const catalog=`SELECT public.canvas_source_library('${site}')`
const admit=`SELECT public.canvas_admit_source('${site}','${asset}','Interview','${digest}','mp4','video/mp4',120)`
const lookup=`SELECT name FROM storage.objects WHERE bucket_id='canvas-sources'`
;(postgresAvailable?describe:describe.skip)('private upload isolation and immutable source identities',()=>{
  beforeAll(()=>{
    pg.start();pg.setup()
    pg.db(`CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO anon,authenticated;
      CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
      CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,primary key(bucket_id,name));
      CREATE TABLE assets(id uuid primary key,site_id uuid,user_id uuid,name text,is_public boolean,file_path text,file_type text,file_size integer);
      GRANT ALL ON assets,storage.objects TO anon,authenticated;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
      CREATE POLICY other_existing_policy ON storage.objects FOR ALL USING(true) WITH CHECK(true);
      CREATE POLICY fixture_asset_owner ON assets FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());`)
    const loc=migration('20261020030000_location_enforcement_scope.sql'), at=loc.indexOf('CREATE FUNCTION public.current_user_has_location_restrictions()')
    pg.db(loc.slice(at,loc.indexOf('$$;',at)+3));pg.db(migration('20261123233000_workspace_screen_scope.sql'))
    pg.db(migration('20261210010900_canvas_source_uploads.sql'))
    pg.db(migration('20261210014000_canvas_source_object_admission.sql'));pg.enable()
  })
  afterAll(()=>pg.stop())
  test('exact upload retry is safe; metadata-only assets stay hidden until storage has the object',()=>{
    expect(pg.rpc(admit)).toMatchObject({id:asset,name:'Interview'})
    expect(pg.rpc(admit)).toMatchObject({id:asset});expect(pg.rpc(admit.replace("'Interview'","'Changed'")).error.code).toBe('asset_unavailable')
    expect(pg.rpc(catalog).items).toHaveLength(0)
    // Storage probes may precede backend metadata. Neither probes nor mismatched
    // completions may make a source readable or listable.
    expect(()=>pg.call(`INSERT INTO storage.objects VALUES('canvas-sources','${key}','{"size":12,"mimetype":"video/mp4"}')`)).toThrow(/row-level security/)
    pg.call(`INSERT INTO storage.objects VALUES('canvas-sources','${key}',NULL)`)
    expect(pg.rpc(catalog).items).toEqual([]); expect(pg.call(lookup)).toBe('')
    for (const metadata of [{size:121,mimetype:'video/mp4'},{size:120,mimetype:'video/webm'}]) {
      pg.db(`UPDATE storage.objects SET metadata='${JSON.stringify(metadata)}'`)
      expect(pg.rpc(catalog).items).toEqual([]); expect(pg.call(lookup)).toBe('')
    }
    pg.db(`UPDATE storage.objects SET metadata='{"size":120,"mimetype":"video/mp4"}'`)
    // A second visible asset row cannot claim the first row's private object.
    pg.db(`INSERT INTO assets SELECT '${uuid(735)}',site_id,user_id,'Different asset',false,file_path,file_type,file_size FROM assets WHERE id='${asset}'`)
    expect(pg.rpc(catalog).items.map((r:{id:string})=>r.id)).toEqual([asset]);expect(pg.call(lookup)).toBe(key)
  })
  test('anon, wrong actor, revoked source and direct overwrite cannot read or alter private bytes',()=>{
    expect(pg.call(lookup,ids.owner,'anon')).toBe('');expect(pg.call(lookup,ids.foreign)).toBe('');expect(pg.call(lookup,ids.collaborator)).toBe('')
    expect(()=>pg.call(`INSERT INTO storage.objects VALUES('canvas-sources','${site}/${uuid(731)}/${digest}.mp4')`)).toThrow()
    expect(pg.call(`UPDATE storage.objects SET name='replacement' WHERE name='${key}' RETURNING name`)).toBe('')
    expect(pg.call(`DELETE FROM storage.objects WHERE name='${key}' RETURNING name`)).toBe('')
    pg.db(`UPDATE assets SET is_public=true WHERE id='${asset}'`);expect(pg.call(lookup)).toBe('');expect(pg.rpc(catalog).items).toHaveLength(0)
    pg.db(`UPDATE site_members SET blocked_screens=ARRAY['assets'] WHERE user_id='${ids.collaborator}'`)
    expect(pg.rpc(catalog,ids.collaborator)).toEqual({error:{code:'forbidden'}})
  })
})