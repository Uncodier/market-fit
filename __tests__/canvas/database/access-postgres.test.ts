/** @jest-environment node */
import { canvasDatabase, command, create, denied, hidden, history, ids, operation, postgresAvailable, site, snapshot, uuid } from './fixture'

;(postgresAvailable ? describe : describe.skip)('Canvas site rollout and row access on disposable PostgreSQL', () => {
  const pg = canvasDatabase()
  const features = (tenant = site) => `SELECT public.read_canvas_features('${tenant}')`
  const allOff = { editor: false, assistant: false, media: false }
  beforeAll(pg.start, 30000)
  beforeEach(pg.setup)
  afterAll(pg.stop)

  it('requires trusted opt-in and a visible site, including for direct authenticated RPCs', () => {
    expect(pg.rpc(features())).toEqual(allOff)
    expect(pg.rpc(create(100))).toEqual(denied('forbidden'))
    pg.db(`INSERT INTO public.canvas_site_features(site_id) VALUES ('${site}')`)
    expect(pg.rpc(features())).toEqual(allOff)
    pg.db(`UPDATE public.canvas_site_features SET editor_enabled=true,assistant_enabled=true`)
    expect(pg.rpc(features())).toEqual({ editor: true, assistant: true, media: false })
    for (const who of [ids.foreign, ids.inactive, uuid(123)]) {
      expect(pg.rpc(features(), who)).toEqual(allOff)
      expect(pg.call('SELECT count(*) FROM canvas_site_features', who)).toBe('0')
    }
    for (const stmt of ["UPDATE canvas_site_features SET media_enabled=true", 'TRUNCATE canvas_site_features',
      'DELETE FROM canvas_site_features', `INSERT INTO canvas_site_features(site_id) VALUES ('${ids.otherSite}')`]) {
      expect(() => pg.call(stmt)).toThrow(/permission denied/)
    }
    expect(pg.rpc(features(uuid(999)))).toEqual(allOff)
    expect(JSON.parse(pg.db(`SET ROLE authenticated; SELECT read_canvas_features('${site}')`))).toEqual(allOff)
    expect(JSON.parse(pg.call(`BEGIN ISOLATION LEVEL REPEATABLE READ; ${features()}; COMMIT`))).toEqual(allOff)
    expect(JSON.parse(pg.call(`BEGIN ISOLATION LEVEL REPEATABLE READ; ${create(100)}; COMMIT`))).toEqual(denied('forbidden'))
    const id = pg.rpc(create(101)).canvas_id
    pg.db('UPDATE canvas_site_features SET editor_enabled=false')
    expect(pg.rpc(features())).toEqual(allOff)
    for (const sql of [history(id), snapshot(id), operation(101), create(101)]) expect(pg.rpc(sql)).toEqual(denied('forbidden'))
    expect(pg.call('SELECT count(id) FROM canvases')).toBe('0')
    expect(pg.call('SELECT count(*) FROM canvas_versions')).toBe('0')
  })

  it('separates API roles, immutable versions/creator, direct writes, clone origin and private receipts', () => {
    pg.enable()
    const id = pg.rpc(create(100)).canvas_id
    expect(pg.call('SELECT created_by_user_id FROM canvases')).toBe(ids.owner)
    for (const role of ['anon', 'service_role']) {
      for (const query of [features(), snapshot(id), operation(100), create(101), 'SELECT site_id FROM canvases']) {
        expect(() => pg.call(query, ids.owner, role)).toThrow(/permission denied/)
      }
    }
    for (const query of ['UPDATE canvases SET head_version=30', 'DELETE FROM canvas_versions',
      `UPDATE canvases SET created_by_user_id='${ids.admin}'`, 'TRUNCATE canvas_versions',
      'SELECT source_canvas_id FROM canvases', 'SELECT * FROM canvas_operations', 'SELECT * FROM canvas_private.site_usage',
      `SELECT canvas_private.apply_command('${site}','{}')`, `INSERT INTO canvas_versions DEFAULT VALUES`,
      `SELECT canvas_private.commit_pins('${site}','${id}',1,'',NULL,NULL,false)`]) {
      expect(() => pg.call(query)).toThrow(/permission denied/)
    }
    expect(pg.rpc(operation(100), ids.admin)).toEqual(hidden)
    expect(pg.db(`SET ROLE authenticated; SET request.jwt.claims='{"sub":"${ids.owner}","role":"authenticated","is_anonymous":true}';
      SELECT count(id) FROM canvases`)).toBe('0')
    expect(pg.rpc(command(103, { action: 'create', title: 'fake', html: '', producer: 'agent' }))).toEqual(denied('invalid_input'))
  })

  it('intersects licensing, blocked screen, assigned-only creator and location, even on replay', () => {
    pg.enable()
    const ownerId = pg.rpc(create(100)).canvas_id
    const own = pg.rpc(create(100), ids.collaborator).canvas_id
    const copy = command(101, { action: 'clone_version', canvas_id: ownerId, version: 1, title: 'Branch' })
    const clonedId = pg.rpc(copy, ids.collaborator).canvas_id
    expect(pg.rpc(snapshot(ownerId), ids.coOwner)).toMatchObject({ permissions: { update: true, delete: true } })
    expect(pg.rpc(snapshot(ownerId), ids.marketing)).toMatchObject({ permissions: { update: false, insert: false, delete: false } })
    expect(pg.rpc(copy, ids.marketing)).toEqual(denied('forbidden'))
    expect(pg.rpc(command(55, { action: 'archive', canvas_id: own, expected_version: 1 }), ids.collaborator)).toEqual(denied('forbidden'))
    const member = `site_id='${site}' AND user_id='${ids.collaborator}'`
    const set = (s: string) => pg.db(`UPDATE site_members SET ${s} WHERE ${member}`)
    set('restrict_to_assigned_only=true')
    for (const sql of [history(ownerId), snapshot(ownerId), copy, operation(101)]) expect(pg.rpc(sql, ids.collaborator)).toEqual(hidden)
    expect(pg.call('SELECT count(*) FROM canvas_versions', ids.collaborator)).toBe('2')
    expect(pg.rpc(snapshot(clonedId), ids.collaborator)).toMatchObject({ title: 'Branch' })
    set("blocked_screens='{canvases}'")
    const refused = () => {
      expect(pg.rpc(features(), ids.collaborator)).toEqual(allOff)
      expect(pg.call('SELECT count(*) FROM canvas_versions', ids.collaborator)).toBe('0')
      expect(pg.rpc(create(100), ids.collaborator)).toEqual(denied('forbidden'))
    }
    refused(); set("blocked_screens='{}', license_suspended=true"); refused()
    set('license_suspended=false, manually_disabled=true'); refused(); set('manually_disabled=false')
    pg.db(`INSERT INTO site_member_location_restrictions SELECT site_id,id FROM site_members WHERE ${member}`)
    refused(); pg.db('DELETE FROM site_member_location_restrictions')
    pg.db(`UPDATE sites SET archived_at=now() WHERE id='${site}'`); refused()
    expect(pg.rpc(features())).toEqual(allOff)
  })
})