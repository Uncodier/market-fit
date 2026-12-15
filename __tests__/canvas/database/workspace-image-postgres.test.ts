/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { effects, json, useBindingPg } from './binding-fixture'
import { assets, hash, stage } from './binding-scene'
import { command, ids, postgresAvailable, site, snapshot, uuid } from './fixture'

const image = (n: number, mime: string, ext: string, bytes: number) => ({
  id: uuid(n), digest: hash(`image ${n}`), mime, bytes, object_id: uuid(n + 100), object_version: 'v1',
  key: `${site}/${uuid(n)}/${hash(`image ${n}`)}.${ext}`,
})
const png = image(950, 'image/png', 'png', 100), jpeg = image(951, 'image/jpeg', 'jpg', 246),
  webp = image(952, 'image/webp', 'webp', 8388608), gif = image(953, 'image/gif', 'gif', 345)
const list = (targets = [png.id], tenant = site) =>
  `SELECT public.canvas_workspace_images('${tenant}', ARRAY[${targets.map(id => `'${id}'`).join(',')}]::uuid[])`
const metadata = ({ id, digest, mime, bytes, object_id, object_version }: typeof png) => ({ id, digest, mime, bytes, object_id, object_version })

;(postgresAvailable ? describe : describe.skip)('Workspace images (disposable socket-only PostgreSQL)', () => {
  const pg = useBindingPg()
  beforeEach(() => {
    for (const file of ['20261211021000_canvas_editor_general_availability.sql', '20261211023000_screen_scope_private_license_check.sql',
      '20261215004000_canvas_source_confirmation_lookup.sql', '20261215005000_canvas_workspace_images.sql']) pg.db(migration(file))
    pg.db('DELETE FROM public.canvas_site_features; DELETE FROM canvas_private.verified_sources')
    pg.db([png, jpeg, webp, gif].map(a => `INSERT INTO public.assets VALUES('${a.id}','${site}','${ids.owner}','Image',false,'canvas-sources/${a.key}','${a.mime}',${a.bytes});
      INSERT INTO storage.objects VALUES('${a.object_id}','canvas-sources','${a.key}',${json({ size: a.bytes, mimetype: a.mime })},'v1','${ids.owner}');`).join('\n'))
  })

  it('returns only eligible raster metadata and saves a normal image reference without a prepared proof, pins or effects', () => {
    expect(pg.rpc(list([assets.svg.id, png.id, jpeg.id, webp.id, gif.id, png.id, assets.video.id]))).toEqual([png, jpeg, webp].map(metadata))
    expect(pg.rpc(list(Array(25).fill(png.id)))).toEqual([])
    expect(pg.rpc(list([]))).toEqual([])
    const html = stage(`<div class="cv-layer cv-image" data-layer-id="photo" data-workspace-image="${png.id}:${png.digest}"></div>`)
    const created = pg.rpc(command(970, { action: 'create', title: 'Workspace image', html }))
    expect(created).toMatchObject({ saved: true, version: 1 })
    expect(pg.rpc(snapshot(created.canvas_id, 1))).toMatchObject({ html })
    expect(effects(pg)).toMatchObject({ pins: 0, layers: 0, jobs: 0, versions: 1, debits: 0 })
    expect(pg.db(`SELECT (SELECT count(*) FROM canvas_private.source_prepares), (SELECT count(*) FROM canvas_private.verified_sources),
      (SELECT count(*) FROM canvas_private.binding_prepares)`)).toBe('0|0|0')
  })

  it('requires effective read permission on site, screens, asset row and object; never grants a privileged or anonymous caller access', () => {
    for (const role of ['anon', 'service_role', 'canvas_source_attester', 'canvas_media_worker']) {
      expect(() => pg.call(list(), ids.owner, role)).toThrow(/42501/)
    }
    expect(pg.rpc(list([png.id], ids.otherSite))).toEqual([])
    expect(pg.rpc(list(), ids.collaborator)).toEqual([]) // Visible site, hidden asset.
    pg.db('CREATE POLICY shared_fixture_asset ON public.assets FOR SELECT TO authenticated USING (true)')
    expect(pg.rpc(list(), ids.marketing)).toEqual([metadata(png)]) // Readable even without insert.
    for (const actor of [ids.inactive, ids.foreign]) expect(pg.rpc(list(), actor)).toEqual([])
    for (const screen of ['assets', 'canvases']) {
      pg.db(`UPDATE site_members SET blocked_screens=ARRAY['${screen}'] WHERE user_id='${ids.marketing}'`)
      expect(pg.rpc(list(), ids.marketing)).toEqual([])
    }
    pg.db(`CREATE POLICY hidden_fixture_obj ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${png.object_id}')`)
    expect(pg.rpc(list())).toEqual([])
  })

  it('uses only the exact private object, current generation, owner and matching bounded storage metadata', () => {
    const setAsset = (change: string) => pg.db(`UPDATE public.assets SET ${change} WHERE id='${png.id}'`)
    const setObject = (change: string) => pg.db(`UPDATE storage.objects SET ${change} WHERE id='${png.object_id}'`)
    setAsset(`file_path='canvas-sources/${jpeg.key}'`); expect(pg.rpc(list())).toEqual([])
    setAsset(`file_path='canvas-sources/${png.key}',is_public=true`); expect(pg.rpc(list())).toEqual([])
    setAsset('is_public=false'); setObject(`owner_id='${ids.collaborator}'`); expect(pg.rpc(list())).toEqual([])
    setObject(`owner_id='${ids.owner}', archived_at=now()`); expect(pg.rpc(list())).toEqual([])
    setObject('archived_at=NULL,is_delete_marker=true'); expect(pg.rpc(list())).toEqual([])
    setObject(`is_delete_marker=false,version='v2'`); expect(pg.rpc(list())).toEqual([{ ...metadata(png), object_version: 'v2' }])
    setObject(`metadata=${json({ mimetype: png.mime, size: 8388609 })}`); expect(pg.rpc(list())).toEqual([])
    setAsset('file_size=8388609'); expect(pg.rpc(list())).toEqual([])
  })
})