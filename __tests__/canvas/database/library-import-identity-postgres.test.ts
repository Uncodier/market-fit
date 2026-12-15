/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { useBindingPg } from './binding-fixture'
import { actorSql, create, denied, ids, literal, postgresAvailable, site, uuid } from './fixture'

const file = '20261215010000_canvas_library_import_identity.sql'
const first = uuid(940), second = uuid(942), source = uuid(944), other = uuid(946), legacy = uuid(948)
const name = 'Import/Original', digest = 'ab'.repeat(32), size = 83
const input = { tenant: site, original: source, candidate: first, label: name, digest, ext: 'png', mime: 'image/png', size }
function admit(overrides: Partial<typeof input> = {}) {
  const { tenant, original, candidate, label, digest, ext, mime, size } = { ...input, ...overrides }
  return `SELECT public.canvas_admit_library_import(${[tenant, original, candidate, label, digest, ext, mime].map(literal)},${size})`
}
const list = (after: string | null = null, limit = 24) => `SELECT public.canvas_asset_catalog('${site}','Import/',${after ? literal(after) : 'NULL'},${limit})`
const path = (asset: string) => `canvas-sources/${site}/${asset}/${digest}.png`
const receipt = (id = first, label = name) => ({ id, name: label, mime: 'image/png' })
const unavailable = denied('asset_unavailable')

;(postgresAvailable ? describe : describe.skip)('Canvas library import identity (disposable socket-only PostgreSQL)', () => {
  const pg = useBindingPg()
  beforeEach(() => {
    for (const sql of ['20261211021000_canvas_editor_general_availability.sql', '20261211023000_screen_scope_private_license_check.sql',
      '20261212010000_canvas_asset_catalog.sql', '20261214220000_canvas_workspace_videos.sql',
      '20261215004000_canvas_source_confirmation_lookup.sql', '20261215005000_canvas_workspace_images.sql']) pg.db(migration(sql))
    // Deliberately broad asset policies: the new marker must not let even a
    // writer of someone else's visible asset reassign an upload or actor.
    pg.db(`CREATE POLICY fixture_visible ON public.assets FOR SELECT TO authenticated USING (true);
      CREATE POLICY fixture_write ON public.assets FOR INSERT TO authenticated WITH CHECK (true);
      CREATE POLICY fixture_edit ON public.assets FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
      CREATE POLICY fixture_remove ON public.assets FOR DELETE TO authenticated USING (user_id=auth.uid());
      INSERT INTO public.assets VALUES
        ('${source}','${site}','${ids.admin}','${name}',true,'public/original.png','image',NULL),
        ('${other}','${site}','${ids.admin}','${name}',true,'public/other.png',' IMAGE/PNG; charset=utf-8',${size}),
        ('${legacy}','${site}','${ids.owner}','${name}',false,'${path(legacy)}','image/png',${size})`)
    pg.db(migration(file))
  })

  it('reuses only a matching (site,actor,original) and byte identity, even after a rename; never backfills a lookalike upload', () => {
    expect(pg.db('SELECT count(*) FROM public.assets WHERE canvas_import_source_id IS NOT NULL')).toBe('0')
    expect(pg.rpc(admit())).toEqual(receipt())
    expect(pg.rpc(admit())).toEqual(receipt())
    expect(pg.rpc(admit({ candidate: second }))).toEqual(receipt())
    for (const change of [{ digest: 'bc'.repeat(32) }, { size: 82 }, { ext: 'jpg', mime: 'image/jpeg' }]) {
      expect(pg.rpc(admit({ candidate: second, ...change }))).toEqual(unavailable)
    }
    pg.db(`UPDATE assets SET name='Renamed' WHERE id='${source}'`)
    expect(pg.rpc(admit({ candidate: second }))).toEqual(unavailable)
    expect(pg.rpc(admit({ candidate: second, label: 'Renamed' }))).toEqual(receipt(first, 'Renamed'))
    expect(pg.db(`SELECT name FROM assets WHERE id='${first}'`)).toBe(name)
    expect(pg.rpc(admit({ original: other, candidate: second }))).toEqual(receipt(second))
    expect(pg.db(`SELECT count(*), count(DISTINCT id) FROM assets WHERE canvas_import_source_id IS NOT NULL`)).toBe('2|2')
    expect(pg.db(`SELECT canvas_import_source_id IS NULL FROM assets WHERE id='${legacy}'`)).toBe('t')
  })

  it('never claims a colliding candidate UUID, including an unrelated same-owner upload or a hidden asset', () => {
    const collision = admit({ candidate: legacy })
    expect(pg.rpc(collision)).toEqual(unavailable)
    expect(pg.rpc(admit())).toEqual(receipt())
    expect(pg.rpc(collision)).toEqual(unavailable) // both unique keys conflict, with different rows
    expect(pg.rpc(admit({ original: other }))).toEqual(unavailable)
    pg.db(`CREATE POLICY hide_candidate ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${legacy}')`)
    expect(() => pg.rpc(collision)).toThrow(/42501/) // INSERT RETURNING must itself pass SELECT RLS
    expect(pg.db(`SELECT canvas_import_source_id IS NULL FROM assets WHERE id='${legacy}'`)).toBe('t')
    expect(pg.rpc(admit({ candidate: source }))).toEqual(denied('invalid_input'))
  })

  it('enriches only emitted public rows with this actor’s visible copy; pre-pagination exclusion preserves cursors and standalone uploads', () => {
    expect(pg.rpc(admit())).toEqual(receipt())
    expect(pg.rpc(admit({ candidate: second }), ids.admin)).toEqual(receipt(second))
    const page = pg.rpc(list(null, 1)), next = pg.rpc(list(page.next, 2))
    expect(page).toEqual({ items: [{ id: source, name, file_type: 'image', file_size: null,
      public_media: true, insertable: false, import_copy_id: first }], next: source, can_upload: true })
    expect(next.next).toBeNull(); expect(next.items.map((a: { id: string }) => a.id)).toEqual([other, legacy])
    expect(next.items.every((a: object) => !('import_copy_id' in a))).toBe(true)
    expect(pg.rpc(list(null, 1), ids.admin).items[0].import_copy_id).toBe(second)
    expect(pg.rpc(list(null, 1), ids.marketing).items[0]).not.toHaveProperty('import_copy_id')
    expect(pg.rpc(`SELECT public.canvas_workspace_images('${site}',ARRAY['${first}'::uuid])`)).toEqual([])
    pg.db(`CREATE POLICY hide_copy ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${first}')`)
    expect(pg.rpc(list(null, 1)).items[0]).not.toHaveProperty('import_copy_id')
    expect(pg.rpc(admit({ candidate: uuid(949) }))).toEqual(unavailable)
    expect(pg.db(`SELECT count(*) FROM assets WHERE canvas_import_source_id='${source}'`)).toBe('2')
  })

  it('requires an authenticated request actor, visible explicitly public source, insert + select, and the asset’s actual row policies', () => {
    for (const role of ['anon', 'service_role', 'canvas_source_attester', 'canvas_media_worker']) {
      for (const sql of [admit(), list()]) expect(() => pg.call(sql, ids.owner, role)).toThrow(/42501/)
    }
    for (const claims of [{ sub: ids.owner, role: 'anon' }, { sub: ids.owner, role: 'authenticated', is_anonymous: true }, {}]) {
      for (const sql of [admit(), list()]) {
        expect(JSON.parse(pg.db(`SET ROLE authenticated; SET request.jwt.claims=${literal(JSON.stringify(claims))}; ${sql}`))).toEqual(denied('forbidden'))
      }
    }
    for (const actor of [ids.marketing, ids.inactive, ids.foreign]) expect(pg.rpc(admit(), actor)).toEqual(denied('forbidden'))
    expect(pg.rpc(admit({ tenant: ids.otherSite }))).toEqual(denied('forbidden'))
    expect(pg.rpc(admit({ tenant: ids.otherSite }), ids.foreign)).toEqual(unavailable)
    pg.db(`CREATE POLICY hide_new ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${first}')`)
    expect(() => pg.rpc(admit())).toThrow(/42501/)
    pg.db(`DROP POLICY hide_new ON assets; CREATE POLICY deny_new ON assets AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false)`)
    expect(() => pg.rpc(admit())).toThrow(/42501/)
    pg.db(`DROP POLICY deny_new ON assets; CREATE POLICY hide_source ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${source}')`)
    expect(pg.rpc(admit())).toEqual(unavailable)
    expect(pg.rpc(list()).items.map((a: {id: string}) => a.id)).not.toContain(source)
    pg.db(`DROP POLICY hide_source ON assets`)
    for (const value of ['false', 'NULL']) {
      pg.db(`UPDATE assets SET is_public=${value} WHERE id='${source}'`)
      expect(pg.rpc(admit())).toEqual(unavailable)
    }
    expect(pg.db(`SELECT count(*) FROM assets WHERE canvas_import_source_id IS NOT NULL`)).toBe('0')
  })

  it('validates normalized format/length and class-specific bounds, including unknown original size', () => {
    for (const change of [{ ext: 'svg', mime: 'image/svg+xml' }, { ext: 'png', mime: 'image/jpeg' },
      { size: 8388609 }, { size: 0 }, { size: 16777217, mime: 'video/mp4', ext: 'mp4' }, { digest: 'A'.repeat(64) },
      { digest: '0'.repeat(63) }, { ext: '../png' }, { label: ' ' }, { label: 'X'.repeat(201) }, { label: 'a\tb' }]) {
      expect(pg.rpc(admit(change))).toEqual(denied('invalid_input'))
    }
    expect(pg.rpc(admit({ original: other, size: size+1 }))).toEqual(unavailable)
    for (const [n, suffix, fileType, mime, ext, bytes] of [
      [970, 'JPEG', 'image', 'image/jpeg', 'jpg', 8388608], [971, 'webp', 'image/webp', 'image/webp', 'webp', 1],
      [972, 'm4v', 'video', 'video/mp4', 'mp4', 16777216], [973, 'webm', 'video/webm', 'video/webm', 'webm', 1],
    ] as const) {
      pg.db(`UPDATE assets SET file_path='public/original.${suffix}',file_type='${fileType}' WHERE id='${source}';`)
      expect(pg.rpc(admit({ candidate: uuid(n), mime, ext, size: bytes }))).toEqual({ id: uuid(n), name, mime })
      pg.db(`DELETE FROM assets WHERE id='${uuid(n)}'`)
    }
  })

  it('rejects retags, malformed/private/cross-site sources, cross-actor direct claims, and publicizing or moving an internal copy', () => {
    const raw = (author: string, tenant: string, original: string, p = path(second)) => `INSERT INTO assets
      (id,site_id,user_id,name,is_public,file_path,file_type,file_size,canvas_import_source_id) VALUES
      ('${second}','${tenant}','${author}','${name}',false,'${p}','image/png',${size},'${original}')`
    expect(() => pg.call(raw(ids.admin, site, source))).toThrow(/42501/)
    expect(() => pg.call(raw(ids.owner, site, source, path(legacy)))).toThrow(/23514/)
    expect(() => pg.call(raw(ids.owner, site, legacy))).toThrow(/42501/)
    expect(() => pg.call(raw(ids.foreign, ids.otherSite, source, path(second).replace(site, ids.otherSite)), ids.foreign)).toThrow(/42501/)
    pg.db(`CREATE POLICY hidden_new ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${second}')`)
    expect(() => pg.call(raw(ids.owner, site, source))).toThrow(/42501/) // direct insert, no RETURNING
    pg.db('DROP POLICY hidden_new ON assets')
    expect(() => pg.call(`UPDATE assets SET canvas_import_source_id='${source}' WHERE id='${legacy}'`)).toThrow(/42501/)
    expect(pg.rpc(admit())).toEqual(receipt())
    for (const assignment of [`canvas_import_source_id='${other}'`, 'canvas_import_source_id=NULL', `user_id='${ids.admin}'`,
      `id='${second}'`, 'is_public=true', `file_size=${size+1}`]) {
      expect(() => pg.call(`UPDATE assets SET ${assignment} WHERE id='${first}'`)).toThrow(/42501|23514/)
    }
    expect(() => pg.db(`UPDATE assets SET site_id='${ids.otherSite}' WHERE id='${source}'`)).toThrow(/23503/)
    pg.db(`CREATE POLICY hidden_original ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> '${source}')`)
    expect(() => pg.call(`UPDATE assets SET canvas_import_source_id=NULL WHERE id='${first}'`)).toThrow(/42501/)
    expect(() => pg.call(raw(ids.owner, site, source), ids.owner)).toThrow(/42501/)
    expect(pg.db(`SELECT canvas_import_source_id FROM assets WHERE id='${first}'`)).toBe(source)
  })

  it('original deletion detaches only provenance, preserving someone else’s private asset, storage object, and revision pin', () => {
    expect(pg.rpc(admit())).toEqual(receipt())
    const canvas = pg.rpc(create(990)).canvas_id, object = uuid(991)
    pg.db(`INSERT INTO storage.objects VALUES ('${object}','canvas-sources','${path(first).slice(15)}',
      '{"size":${size},"mimetype":"image/png"}','v1','${ids.owner}');
      INSERT INTO canvas_private.canvas_revision_assets VALUES ('${site}','${canvas}',1,'${first}','${digest}','${object}','v1');
      CREATE POLICY hide_copy ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>'${first}' OR user_id=auth.uid())`)
    expect(pg.call(`DELETE FROM assets WHERE id='${source}' RETURNING id`, ids.admin)).toBe(source)
    expect(pg.db(`SELECT id, canvas_import_source_id IS NULL, file_path FROM assets WHERE id='${first}'`)).toBe(`${first}|t|${path(first)}`)
    expect(pg.rpc(`SELECT public.canvas_workspace_images('${site}',ARRAY['${first}'::uuid])`)).toEqual([
      { id: first, digest, mime: 'image/png', bytes: size, object_id: object, object_version: 'v1' },
    ])
    expect(pg.db(`SELECT asset_id,object_id,digest FROM canvas_private.canvas_revision_assets WHERE canvas_id='${canvas}'`)).toBe(`${first}|${object}|${digest}`)
    pg.db(`INSERT INTO assets VALUES ('${source}','${site}','${ids.admin}','${name}',true,'public/new.png','image',NULL)`)
    expect(pg.rpc(admit())).toEqual(unavailable) // recreated original cannot adopt the detached private upload
    expect(pg.rpc(admit({ candidate: second }))).toEqual(receipt(second))
  })

  it('two distinct candidates overlap in separate transactions and converge on the committed winner', async () => {
    const [one, two] = await Promise.all([pg.open(), pg.open()])
    expect(one.pid).not.toBe(two.pid)
    expect(JSON.parse(await one.execute(actorSql(`BEGIN; ${admit()}`)))).toEqual(receipt())
    const pending = two.execute(actorSql(admit({ candidate: second })))
    await pg.waitOn(two.pid, one.pid, 'row')
    await one.execute('COMMIT')
    expect(JSON.parse(await pending)).toEqual(receipt())
    expect(pg.db(`SELECT id FROM assets WHERE canvas_import_source_id='${source}'`)).toBe(first)
  })

  it('rechecks source visibility after waiting on another importer’s uncommitted claim', async () => {
    const [one, two] = await Promise.all([pg.open(), pg.open()])
    expect(JSON.parse(await one.execute(actorSql(`BEGIN; ${admit()}`)))).toEqual(receipt())
    const pending = two.execute(actorSql(admit({ candidate: second })))
    await pg.waitOn(two.pid, one.pid, 'row')
    await one.execute(`UPDATE public.assets SET is_public=false WHERE id='${source}'; COMMIT`)
    expect(JSON.parse(await pending)).toEqual(unavailable)
    expect(pg.rpc(list()).items[0]).not.toHaveProperty('import_copy_id')
    expect(pg.db(`SELECT id FROM assets WHERE canvas_import_source_id='${source}'`)).toBe(first)
  })

  it('leaves the upload RPC, Storage policies and pin identity intact; ordinary uploads can still be replayed and listed', () => {
    const upload = `SELECT public.canvas_admit_source('${site}','${second}','Import/Standalone','${digest}','png','image/png',${size})`
    expect(pg.rpc(upload)).toEqual(receipt(second, 'Import/Standalone'))
    expect(pg.rpc(upload)).toEqual(receipt(second, 'Import/Standalone'))
    expect(pg.rpc(upload.replace('Standalone','Other'))).toEqual(unavailable)
    expect(pg.rpc(admit({ candidate: second }))).toEqual(unavailable)
    expect(pg.rpc(admit())).toEqual(receipt())
    expect(pg.rpc(list()).items[0]).toMatchObject({ id: second, name: 'Import/Standalone', public_media: false, insertable: false })
    expect(pg.db(`SELECT canvas_import_source_id IS NULL FROM assets WHERE id='${second}'`)).toBe('t')
    expect(pg.db('SELECT count(*) FROM canvas_private.canvas_revision_assets')).toBe('0')
  })
})