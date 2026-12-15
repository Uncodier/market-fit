/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { asRole, attester, json, sourceProof, useBindingPg } from './binding-fixture'
import { hash, assets } from './binding-scene'
import { denied, ids, literal, postgresAvailable, site, uuid } from './fixture'

const sqlFile = '20261212010000_canvas_asset_catalog.sql'
const image = { id: uuid(903), object: uuid(904), digest: hash('Synthetic local raster'), mime: 'image/png', bytes: 97,
  ext: 'png', generation: 'g1', key: `${site}/${uuid(903)}/${hash('Synthetic local raster')}.png` }
const src = (id = image.id, tenant = site) => `SELECT public.canvas_library_thumbnail_source('${tenant}','${id}')`
const list = (q = '', after: string | null = null, limit = 24, tenant = site) =>
  `SELECT public.canvas_asset_catalog('${tenant}',${literal(q)},${after ? literal(after) : 'NULL'},${limit})`
type Row = { id: string; insertable: boolean }
const summary = (page: { items: Row[] }) => page.items.map(a => [a.id, a.insertable])

;(postgresAvailable ? describe : describe.skip)('Live Canvas asset catalog and thumbnail source (socket-only PostgreSQL)', () => {
  // Real Canvas, reader, Storage, screen and attestation SQL; actor-owned assets in this fixture use RLS.
  const pg = useBindingPg()
  beforeEach(() => {
    pg.db(migration('20261211021000_canvas_editor_general_availability.sql'))
    pg.db(migration('20261211023000_screen_scope_private_license_check.sql'))
    pg.db('DELETE FROM public.canvas_site_features') // Editor GA. No media, upload rollouts, or worker needed for a read.
    pg.db(migration(sqlFile))
    pg.db(`INSERT INTO assets VALUES('${image.id}','${site}','${ids.owner}','Catalog/private',false,'canvas-sources/${image.key}','${image.mime}',${image.bytes});
      INSERT INTO storage.objects VALUES('${image.object}','canvas-sources','${image.key}',${json({ size: image.bytes, mimetype: image.mime })},'g1','${ids.owner}');`)
    expect(pg.rpc(`SELECT public.canvas_source_generation('${site}','${image.id}')`)).toEqual({ id: image.object, version: 'g1' })
    expect(asRole(pg, attester, sourceProof(image))).toBe('t')
    expect(pg.call(`SELECT public.canvas_verify_source('${site}','${image.id}','${image.object}','g1')`)).toBe('t')
  })

  it('keyset-pages the visible catalog before checking sources; public, staged and legacy assets are not verified', () => {
    const first = uuid(899), publicId = uuid(900), invisible = uuid(901), wrongTenant = uuid(902), staged = uuid(905)
    pg.db(`INSERT INTO assets(id,site_id,user_id,name,is_public,file_path,file_type,file_size) VALUES
      ('${first}','${site}','${ids.owner}','CaTaLoG/100%',false,'arbitrary-private-path','image/png',7),
      ('${publicId}','${site}','${ids.owner}','Catalog/public',true,'https://outside.test/private-sentinel','video/mp4',9),
      ('${invisible}','${site}','${ids.collaborator}','Catalog/hidden from actor',true,'public','image/png',2),
      ('${wrongTenant}','${ids.otherSite}','${ids.owner}','Catalog/wrong site',true,'public','image/png',2),
      ('${staged}','${site}','${ids.owner}','Catalog/staged',false,'canvas-sources/${image.key}','image/png',${image.bytes})`)
    const one = pg.rpc(list('catalog/', null, 2)), two = pg.rpc(list('catalog/', one.next, 2))
    expect(summary(one)).toEqual([[first, false], [publicId, false]])
    expect(one).toMatchObject({ next: publicId, can_upload: true })
    expect(summary(two)).toEqual([[image.id, true], [staged, false]])
    expect(two.next).toBeNull()
    expect(pg.rpc(list('catalog/', staged))).toEqual({ items: [], next: null, can_upload: true })
    expect(summary(pg.rpc(list('%')))).toEqual([[first, false]]) // literal, not a wildcard
    expect(pg.rpc(list('', null, 25))).toEqual(denied('invalid_input'))
    expect(pg.rpc(list('', null, 0))).toEqual(denied('invalid_input'))
    expect(pg.rpc(list('x'.repeat(201)))).toEqual(denied('invalid_input'))
    expect(JSON.stringify([one, two])).not.toMatch(/file_path|private-sentinel|arbitrary-private-path|canvas-sources|object_id|digest/)
    expect(pg.call(src(staged))).toBe(''); expect(pg.call(src(publicId))).toBe('')
    expect(pg.rpc(`SELECT public.canvas_source_library('${site}','Catalog/')`).items.map((a: Row) => a.id)).toEqual([image.id])
  })

  it('requires BOTH screens, current site/role and current row RLS even when the asset is visible through a later permissive policy', () => {
    pg.db(`CREATE POLICY fixture_shared_assets ON public.assets FOR SELECT TO authenticated USING (true)`)
    expect(summary(pg.rpc(list('Catalog/'), ids.marketing))).toEqual([[image.id, true]])
    expect(pg.rpc(list('Catalog/'), ids.marketing).can_upload).toBe(false)
    expect(pg.rpc(src(), ids.marketing)).toEqual({ digest: image.digest, mime: 'image/png', bytes: image.bytes, object_id: image.object, object_version: 'g1' })
    for (const actor of [ids.foreign, ids.inactive]) {
      expect(pg.rpc(list(), actor)).toEqual(denied('forbidden')); expect(pg.call(src(), actor)).toBe('')
    }
    expect(pg.rpc(list('', null, 24, ids.otherSite))).toEqual(denied('forbidden'))
    expect(pg.call(src(image.id, ids.otherSite))).toBe('')
    for (const field of ["blocked_screens=ARRAY['assets']", "blocked_screens=ARRAY['canvases']", 'license_suspended=true']) {
      pg.db(`UPDATE site_members SET ${field} WHERE user_id='${ids.marketing}'`)
      expect(pg.rpc(list(), ids.marketing)).toEqual(denied('forbidden')); expect(pg.call(src(), ids.marketing)).toBe('')
      pg.db(`UPDATE site_members SET blocked_screens='{}',license_suspended=false WHERE user_id='${ids.marketing}'`)
    }
    pg.db(`INSERT INTO site_member_location_restrictions SELECT site_id,id FROM site_members WHERE user_id='${ids.marketing}'`)
    expect(pg.rpc(list(), ids.marketing)).toEqual(denied('forbidden')); expect(pg.call(src(), ids.marketing)).toBe('')
    pg.db(`CREATE POLICY fixture_hidden_asset ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${image.id}')`)
    expect(pg.rpc(list('Catalog/')).items).toEqual([]); expect(pg.call(src())).toBe('')
    pg.db(`UPDATE sites SET archived_at=now() WHERE id='${site}'`)
    expect(pg.rpc(list())).toEqual(denied('forbidden')); expect(pg.call(src())).toBe('')
  })

  it('returns only checked raster identity, never another generation, hidden object, pre-attestation or a worker grant', () => {
    const source = { digest: image.digest, mime: image.mime, bytes: image.bytes, object_id: image.object, object_version: 'g1' }
    expect(pg.rpc(src())).toEqual(source); expect(pg.call(src(assets.svg.id))).toBe(''); expect(pg.call(src(assets.video.id))).toBe('')
    for (const role of ['anon', 'service_role', 'canvas_source_attester', 'canvas_media_worker']) {
      for (const sql of [src(), list()]) expect(() => pg.call(sql, ids.owner, role)).toThrow(/42501/)
    }
    pg.db(`CREATE POLICY fixture_hidden_object ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${image.object}')`)
    expect(summary(pg.rpc(list('Catalog/')))).toEqual([[image.id, false]]); expect(pg.call(src())).toBe('')
    pg.db(`DROP POLICY fixture_hidden_object ON storage.objects; UPDATE storage.objects SET owner_id='${ids.collaborator}' WHERE id='${image.object}'`)
    expect(pg.call(src())).toBe('')
    pg.db(`UPDATE storage.objects SET owner_id='${ids.owner}',version='g2' WHERE id='${image.object}'`)
    expect(summary(pg.rpc(list('Catalog/')))).toEqual([[image.id, false]]); expect(pg.call(src())).toBe('')
    expect(pg.rpc(`SELECT public.canvas_source_generation('${site}','${image.id}')`).version).toBe('g2')
    expect(asRole(pg, attester, sourceProof({ ...image, generation: 'g2' }))).toBe('t'); expect(pg.call(src())).toBe('')
    expect(pg.call(`SELECT public.canvas_verify_source('${site}','${image.id}','${image.object}','g2')`)).toBe('t')
    expect(pg.rpc(src())).toEqual({ ...source, object_version: 'g2' })
    pg.db(`UPDATE storage.objects SET is_delete_marker=true WHERE id='${image.object}'`)
    expect(pg.call(src())).toBe(''); expect(summary(pg.rpc(list('Catalog/')))).toEqual([[image.id, false]])
    expect(pg.db(`SELECT (SELECT count(*) FROM canvas_private.media_jobs),(SELECT count(*) FROM canvas_private.canvas_revision_assets),
      (SELECT count(*) FROM public.debits),(SELECT count(*) FROM canvas_private.source_prepares)`)).toBe('0|0|0|0')
  })
})