/** @jest-environment node */
import { createHash } from 'node:crypto'
import { canvasDatabase, command, create, denied, history, ids, operation, postgresAvailable, site, snapshot, uuid } from './fixture'

;(postgresAvailable ? describe : describe.skip)('Canvas transactions on disposable UTF8 PostgreSQL', () => {
  const pg = canvasDatabase()
  beforeAll(pg.start, 30000)
  beforeEach(() => { pg.setup(); pg.enable() })
  afterAll(pg.stop)
  const source = `<!-- keep -->\r\n<script>const s = '🎬';</script><svg/><h1 id='a'>launch</h1>\n`
  it('keeps exact bytes, canonical SHA-256, historical snapshots and original outcomes', () => {
    const first = pg.rpc(create(101, source)), id = first.canvas_id
    expect(first).toEqual({ saved: true, changed: true, canvas_id: id, version: 1, editor_path: `/canvas/${id}?version=1` })
    const v1 = pg.rpc(snapshot(id))
    expect(v1).toMatchObject({ html: source, bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex'),
      width: null, height: null, duration_ms: null, runtime_version: null, title: 'First canvas' })
    const edit = command(102, { action: 'patch', canvas_id: id, expected_version: 1, changes: [
      { old_text: 'launch', new_text: 'first' }, { old_text: 'first', new_text: 'déjà' },
    ] })
    const v2 = pg.rpc(edit)
    expect(v2).toMatchObject({ saved: true, changed: true, version: 2 })
    expect(pg.rpc(command(103, { action: 'replace', canvas_id: id, expected_version: 2, html: source.replace('launch', 'déjà') })))
      .toMatchObject({ changed: false, version: 2 })
    expect(pg.rpc(command(104, { action: 'rename', canvas_id: id, expected_version: 2, title: 'Library' })))
      .toMatchObject({ changed: true, version: 3 })
    expect(pg.rpc(snapshot(id))).toMatchObject({ html: source.replace('launch', 'déjà'), title: 'Library', version: 3 })
    const clone = command(105, { action: 'clone_version', canvas_id: id, version: 1, title: 'Branch' })
    const branch = pg.rpc(clone, ids.collaborator)
    expect(pg.rpc(clone, ids.collaborator)).toEqual(branch)
    expect(pg.rpc(snapshot(branch.canvas_id))).toMatchObject({ title: 'Branch', html: source, version: 1, sha256: v1.sha256 })
    expect(pg.call(`SELECT created_by_user_id FROM canvases WHERE id='${branch.canvas_id}'`)).toBe(ids.collaborator)
    expect(pg.rpc(command(106, { action: 'restore_version', canvas_id: id, version: 1, expected_version: 3 }))).toMatchObject({ version: 4 })
    expect(pg.rpc(snapshot(id))).toMatchObject({ html: source, title: v1.title, sha256: v1.sha256, version: 4 })
    expect(pg.rpc(snapshot(id, 3))).toMatchObject({ html: source.replace('launch', 'déjà'), version: 3, head_version: 4 })
    expect(pg.rpc(edit)).toEqual(v2)
    expect(pg.rpc(operation(102))).toEqual(v2)
    expect(pg.rpc(create(101, source))).toEqual(first)
    expect(pg.rpc(create(101, 'different'))).toEqual(denied('operation_mismatch'))
    const hist = pg.rpc(history(id, undefined, 2))
    expect(hist).toMatchObject({ next_cursor: 3, items: [{ version: 4, change_kind: 'restore_version', sha256: v1.sha256 },
      { version: 3, change_kind: 'rename', producer: 'editor', author_id: ids.owner }] })
    expect(JSON.stringify(hist)).not.toContain('source_html')
    expect(pg.rpc(history(id, 3, 2))).toMatchObject({ items: [{ version: 2 }, { version: 1 }], next_cursor: null })
  })

  it('expands starter@1 once, escapes authored title, supports literal search, tied cursors and archived state', () => {
    const template = { action: 'create', title: ' <&> 100% ', template: 'starter@1', width: 1080, height: 1920, fps: 25, duration_ms: 1 }
    const id = pg.rpc(command(110, template)).canvas_id
    const saved = pg.rpc(snapshot(id))
    expect(saved).toMatchObject({ title: '<&> 100%', width: 1080, height: 1920, duration_ms: 1, runtime_version: '1' })
    expect(saved.html).toContain('<title>&lt;&amp;&gt; 100%</title>')
    expect(saved.html).toContain('data-fps="25"'); expect(saved.html).toContain('data-layer-id="headline"')
    expect(pg.rpc(command(110, { ...template, width: 100 }))).toEqual(denied('operation_mismatch'))
    const others = [111,112,113].map(key => pg.rpc(create(key)).canvas_id)
    pg.enable(ids.otherSite); pg.rpc(command(111, template, ids.otherSite), ids.foreign)
    pg.db("UPDATE canvases SET updated_at='2026-01-01T12:00:00Z'")
    const collection = (query: string, status: string, limit: number, at?: string, after?: string) =>
      pg.rpc(`SELECT canvas_collection('${site}','${query}','${status}',${at ? `'${at}'` : 'NULL'},${after ? `'${after}'` : 'NULL'},${limit})`)
    const page1 = collection('', 'active', 2), page2 = collection('', 'active', 2, page1.next_cursor.updated_at, page1.next_cursor.id)
    expect(page2.next_cursor).toBeNull()
    expect([...page1.items, ...page2.items].map(i => i.canvas_id)).toEqual([...others,id].sort().reverse())
    expect(collection('%', 'active', 20).items).toHaveLength(1)
    expect(pg.rpc(command(114, { action: 'archive', canvas_id: id, expected_version: 1 }))).toMatchObject({ changed: true, version: 2 })
    expect(collection('%', 'active', 20).items).toEqual([])
    expect(collection('%', 'archived', 20).items).toMatchObject([{ canvas_id: id, head_version: 2 }])
    expect(pg.rpc(snapshot(id, 1))).toMatchObject({ version: 1, html: saved.html, permissions: { update: false } })
    expect(pg.rpc(command(115, { action: 'replace', canvas_id: id, html: 'no', expected_version: 2 }))).toEqual(denied('archived'))
    expect(pg.rpc(command(116, { action: 'unarchive', canvas_id: id, expected_version: 2 }))).toMatchObject({ changed: true, version: 3 })
    expect(pg.rpc(snapshot(id))).toMatchObject({ html: saved.html, archived_at: null, permissions: { update: true } })
    expect(pg.rpc(operation(115))).toEqual(denied('archived'))
  })

  it('validates every command at the database, and journals authorized rejections without partial changes', () => {
    const id = pg.rpc(create(200, 'AA aaa ok')).canvas_id
    const patch = { action: 'patch', canvas_id: id, expected_version: 1, changes: [{ old_text: 'ok', new_text: 'yes' }, { old_text: 'aa', new_text: 'x' }] }
    expect(pg.rpc(command(201, patch))).toEqual(denied('patch_conflict'))
    expect(pg.rpc(operation(201))).toEqual(denied('patch_conflict'))
    expect(pg.rpc(command(202, { ...patch, changes: [{ old_text: 'missing', new_text: '' }] }))).toEqual(denied('patch_conflict'))
    const absent = { action: 'restore_version', canvas_id: id, expected_version: 1, version: 2 }
    expect(pg.rpc(command(203, absent))).toEqual(denied('not_found'))
    expect(pg.rpc(command(203, { ...absent, version: 1 }))).toEqual(denied('operation_mismatch'))
    const bad = [{ action: 'create', html: '', title: 'x', site_id: ids.otherSite },
      { action: 'create', title: '\n\t', html: '' }, { action: 'create', title: 'x', html: '', template: 'starter@1' },
      { action: 'create', title: 'x', template: 'starter@1', width: 16385 },
      { action: 'create', title: 'x', template: 'starter@1', duration_ms: 1.1 }, { action: 'create', title: 'x', html: null },
      { ...patch, changes: [] }, { ...patch, changes: [{ old_text: '', new_text: 'n' }] }, { ...patch, changes: [{}] },
      { ...patch, changes: Array(101).fill({ old_text: 'ok', new_text: 'no' }) }, { ...patch, expected_version: 2147483648 },
      { ...patch, canvas_id: 'x' }, { ...patch, expected_version: '1' }, { ...patch, summary: false }, { ...patch, producer: 'agent' }]
    for (const p of bad) expect(pg.rpc(command(204, p))).toEqual(denied('invalid_input'))
    expect(pg.rpc(`SELECT canvas_command('${site}','${uuid(204)}',jsonb_build_object('action','create','title','Big','html',repeat('𝄞',65537)))`))
      .toEqual(denied('payload_too_large'))
    const before = pg.db('SELECT history_bytes FROM canvas_private.site_usage')
    expect(pg.rpc(command(205, { action: 'replace', canvas_id: id, html: `<img data-asset-id="${uuid(1)}">`, expected_version: 1 })))
      .toEqual(denied('asset_unavailable'))
    expect(pg.db('SELECT history_bytes FROM canvas_private.site_usage')).toBe(before)
    pg.db('UPDATE canvas_private.site_usage SET history_bytes=268435456')
    expect(pg.rpc(command(206, { action: 'rename', canvas_id: id, expected_version: 1, title: 'No space' }))).toEqual(denied('quota_exceeded'))
    expect(pg.rpc(snapshot(id))).toMatchObject({ version: 1, html: 'AA aaa ok' })
    expect(pg.db('SELECT count(*) FROM canvas_versions')).toBe('1')
    pg.db('UPDATE canvas_private.site_usage SET history_bytes=0,canvas_count=10000'); expect(pg.rpc(create(207))).toEqual(denied('quota_exceeded'))
    pg.db('UPDATE canvas_private.site_usage SET history_bytes=0,canvas_count=1,operation_count=200000')
    expect(pg.rpc(create(208))).toEqual(denied('quota_exceeded')); expect(pg.rpc(operation(208))).toEqual(denied('not_found'))
    expect(pg.rpc(create(200, 'AA aaa ok'))).toMatchObject({ canvas_id: id, version: 1 })
  })
})