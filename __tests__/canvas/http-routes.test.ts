/** @jest-environment node */
import { createHash } from 'node:crypto'
import { GET as list, POST as create } from '@/app/api/canvases/route'
import { GET as snapshot } from '@/app/api/canvases/[canvasId]/route'
import { GET as history } from '@/app/api/canvases/[canvasId]/versions/route'
import { POST as command } from '@/app/api/canvases/[canvasId]/commands/route'
import { GET as operation } from '@/app/api/canvases/operations/[operationId]/route'
import { createClient } from '@/lib/supabase/server'
import { isUserClientKey, requireDelegatedUser } from '@/lib/auth/delegated-user'
import { MAX_CANVAS_REQUEST_BYTES } from '@/lib/canvas/api/input'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/auth/delegated-user', () => ({ requireDelegatedUser: jest.fn(), isUserClientKey: jest.fn() }))

const id = '00000000-0000-4000-8000-000000000001'
const site = '00000000-0000-4000-8000-000000000002'
const actor = '00000000-0000-4000-8000-000000000003'
const key = '00000000-0000-4000-8000-000000000004'
const clone = '00000000-0000-4000-8000-000000000005'
const ctx = { params: Promise.resolve({ canvasId: id }) }
const op = { params: Promise.resolve({ operationId: key }) }
const when = '2026-01-01T00:00:00.123456+00:00'
const row = { canvas_id: id, title: 'A', head_version: 3, width: null, height: null, duration_ms: null, updated_at: when, archived_at: null }
const html = '<!-- 🦋 -->\r\n<script>/* exact */</script>'
const digest = createHash('sha256').update(html).digest('hex')
const permissions = { insert: true, update: true, delete: false }
const flags = { editor: true, assistant: false, media: false }
const saved = (version: number, canvas_id = id) => ({ saved: true, changed: true, version, canvas_id, editor_path: `/canvas/${canvas_id}?version=${version}` })
const getUser = jest.fn()
const rpc = jest.fn()
const get = (query = '', headers: Record<string, string> = {}) => new Request(`https://workspace.test/api/canvases${query}`, {
  headers: { cookie: `mf_current_site_id=${site}`, ...headers },
})
const post = (body: unknown, headers: Record<string, string> = {}) => new Request('https://workspace.test/api/canvases', {
  method: 'POST', headers: { cookie: `mf_current_site_id=${site}`, origin: 'https://workspace.test', host: 'workspace.test',
    'Content-Type': 'application/json', 'Idempotency-Key': key, ...headers }, body: JSON.stringify(body),
})
function dbResult(data: unknown) {
  rpc.mockImplementation(async (name: string) => ({ data: name === 'read_canvas_features' ? flags : data, error: null }))
}
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(isUserClientKey).mockReturnValue(true)
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser }, rpc })
  getUser.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated' } } })
  dbResult(null)
})

describe('Canvas request admission', () => {
  it('requires a verified non-anonymous user even when the active site cookie exists', async () => {
    expect((await list(new Request('https://workspace.test/api/canvases'))).status).toBe(401)
    getUser.mockResolvedValue({ data: { user: { id: actor, role: 'authenticated', is_anonymous: true } } })
    expect((await list(get())).status).toBe(401)
    expect(createClient).toHaveBeenCalledWith(true)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('a public-key misconfiguration is not a reason to use a privileged client', async () => {
    jest.mocked(isUserClientKey).mockReturnValue(false)
    expect((await list(get())).status).toBe(503)
    expect(createClient).not.toHaveBeenCalled()
  })
  it.each(['bad header', ''])('never falls back to a valid cookie when Authorization is present (%p)', async authorization => {
    jest.mocked(requireDelegatedUser).mockResolvedValue({ error: { status: 401 } } as Awaited<ReturnType<typeof requireDelegatedUser>>)
    expect((await command(post({ action: 'archive', expected_version: 1 }, { authorization }), ctx)).status).toBe(401)
    expect(requireDelegatedUser).toHaveBeenCalledWith(authorization)
    expect(createClient).not.toHaveBeenCalled()
  })
  it('uses only the verified delegated client and the separately authorized workspace selector', async () => {
    const delegatedRpc = jest.fn().mockResolvedValueOnce({ data: flags }).mockResolvedValueOnce({ data: saved(1) })
    jest.mocked(requireDelegatedUser).mockResolvedValue({ userId: actor, supabase: { rpc: delegatedRpc }, userEmail: null } as unknown as Awaited<ReturnType<typeof requireDelegatedUser>>)
    expect((await create(post({ title: 'New', template: 'starter@1' }, { authorization: 'Bearer delegate', origin: '' }))).status).toBe(201)
    expect(createClient).not.toHaveBeenCalled()
    expect(delegatedRpc).toHaveBeenCalledWith('canvas_command', { p_command: { action: 'create', title: 'New', template: 'starter@1' }, p_site_id: site, p_operation_id: key })
  })
  it.each<Record<string, string>>([{ origin: '' }, { origin: 'https://sibling.test' }, { 'sec-fetch-site': 'cross-site' }])('rejects cookie writes without exact origin: %p', async headers => {
    expect((await create(post({ title: 'T', html }, headers))).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })
  it.each<Record<string, string>>([
    { cookie: 'mf_current_site_id=%' }, { cookie: 'mf_current_site_id=demo-site' }, { cookie: 'auth=fake' },
    { cookie: `market_fit_demo_site_id=demo-site; mf_current_site_id=${site}` },
    { 'x-canvas-expected-actor': clone }, { 'x-canvas-expected-site': clone },
  ])('rejects invalid, demo, and stale-tab scope selectors: %p', async headers => {
    expect((await list(get('', headers))).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('no feature access, missing RPC, or malformed RPC output is not an empty list', async () => {
    for (const [data, status] of [[{ ...flags, editor: false }, 403], [{}, 503]] as const) {
      rpc.mockResolvedValueOnce({ data })
      const res = await list(get()); expect(res.status).toBe(status); expect(res.headers.get('cache-control')).toBe('private, no-store')
    }
    rpc.mockResolvedValueOnce({ error: { code: 'PGRST202', message: 'unsafe internals' } })
    const res = await list(get()); expect(res.status).toBe(503); expect(await res.text()).not.toContain('unsafe internals')
    expect(rpc.mock.calls.every(([name]) => name === 'read_canvas_features')).toBe(true)
  })
})

describe('authorized bounded reads', () => {
  it('projects only list metadata and passes the exact microsecond timestamp + id on continuation', async () => {
    dbResult({ items: [{ ...row, html, signed_url: 'private' }], permissions, next_cursor: { id, updated_at: when } })
    const res = await list(get('?status=archived&query=%25&limit=2')); expect(res.status).toBe(200)
    const page = await res.json(); expect(page.items[0]).toEqual({ id, title: 'A', head_version: 3, width: null, height: null, duration_ms: null, updated_at: when, archived_at: null })
    expect(page.permissions).toEqual({ edit: true, create: true, delete: false })
    expect(rpc).toHaveBeenLastCalledWith('canvas_collection', { p_site_id: site, p_query: '%', p_status: 'archived', p_before_id: null, p_before_updated_at: null, p_limit: 2 })
    await list(get(`?cursor=${page.next_cursor}`)); expect(rpc).toHaveBeenLastCalledWith('canvas_collection', expect.objectContaining({ p_before_id: id, p_before_updated_at: when }))
  })
  it.each(['?query=a&query=b', '?limit=101', '?site_id=other', '?status=all', '?cursor=!!!', '?cursor=bnVsbA'])('rejects unsupported filters %s', async q => {
    expect((await list(get(q))).status).toBe(400); expect(rpc).toHaveBeenCalledTimes(1)
  })
  it('delivers exact source in JSON, never HTML, with separate restore and edit capabilities', async () => {
    dbResult({ ...row, version: 3, html, sha256: digest, bytes: Buffer.byteLength(html), runtime_version: null, permissions, secret: 'private' })
    const pinned = await snapshot(get('?version=3'), ctx); expect(pinned.headers.get('content-type')).toMatch(/application\/json/)
    const view = await pinned.json(); expect(view.html).toBe(html); expect(view.permissions).toEqual({ edit: false, restore: true, create: true, delete: false }); expect(view.secret).toBeUndefined()
    expect((await (await snapshot(get(), ctx)).json()).permissions.edit).toBe(true)
  })
  it('returns bounded version summaries without copying any HTML or internal fields', async () => {
    dbResult({ items: [{ version: 2, title: 'A', author_id: actor, producer: 'editor', summary: null, change_kind: 'rename', created_at: when, bytes: 123, sha256: digest, html }], next_cursor: 2 })
    const result = await (await history(get('?cursor=3&limit=1'), ctx)).json()
    expect(result).toMatchObject({ next_cursor: '2', items: [{ author_user_id: actor }] }); expect(result.items[0].html).toBeUndefined()
    expect(rpc).toHaveBeenLastCalledWith('canvas_history', { p_canvas_id: id, p_site_id: site, p_before_version: 3, p_limit: 1 })
  })
  it('does not reveal unauthorized resource ids, versions, or raw RPC messages on 404', async () => {
    dbResult({ error: { code: 'not_found', current_version: 99, message: 'hidden source' } })
    const response = await snapshot(get(), ctx); expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: { code: 'not_found', message: 'Canvas resource unavailable.' } })
  })
})

describe('atomic command adapter', () => {
  it.each([
    { action: 'replace', expected_version: 1, html }, { action: 'patch', expected_version: 1, changes: [{ old_text: 'A', new_text: '' }] },
    { action: 'clone_version', version: 1, title: 'Copy' }, { action: 'restore_version', version: 1, expected_version: 3 },
    { action: 'rename', expected_version: 1, title: 'B' }, { action: 'archive', expected_version: 1 }, { action: 'unarchive', expected_version: 1 },
  ])('issues one target-bound command for $action', async input => {
    const isClone = input.action === 'clone_version'; dbResult(isClone ? saved(1, clone) : saved((input.expected_version ?? 1) + 1))
    expect((await command(post(input), ctx)).status).toBe(isClone ? 201 : 200)
    expect(rpc).toHaveBeenLastCalledWith('canvas_command', { p_site_id: site, p_operation_id: key, p_command: { ...input, canvas_id: id } })
    expect(rpc).toHaveBeenCalledTimes(2)
  })
  it.each([
    { title: 'A', template: 'starter@1', html }, { title: 'A', html, actor_id: actor }, { title: 'A', template: 'starter@1', width: 0 },
    { title: 'A', html, producer: 'agent' }, { title: 'A', html: '\ud800' }, { title: 'A', html: '\0' },
  ])('rejects ambiguous, foreign and lossy create input', async input => {
    expect((await create(post(input))).status).toBe(400); expect(rpc).toHaveBeenCalledTimes(1)
  })
  it.each([
    { action: 'replace', canvas_id: clone, expected_version: 1, html }, { action: 'archive' },
    { action: 'patch', expected_version: 1, changes: [{ old_text: '', new_text: 'B' }] },
    { action: 'patch', expected_version: 1, changes: Array.from({ length: 101 }, () => ({ old_text: 'A', new_text: 'B' })) },
  ])('rejects invalid command before mutation', async input => {
    expect((await command(post(input), ctx)).status).toBe(400); expect(rpc).toHaveBeenCalledTimes(1)
  })
  it('enforces a stable UUID operation key, JSON, streamed body and decoded UTF-8 budgets', async () => {
    for (const [req, status] of [
      [post({}, { 'idempotency-key': 'invalid' }), 400], [post({}, { 'content-type': 'text/plain' }), 415],
      [post({}, { 'content-length': String(MAX_CANVAS_REQUEST_BYTES + 1) }), 413],
      [post({ html: 'x'.repeat(MAX_CANVAS_REQUEST_BYTES + 1) }), 413],
      [post({ title: 'Big', html: '🙂'.repeat(65537) }), 413],
    ] as const) expect((await create(req)).status).toBe(status)
    expect(rpc.mock.calls.every(([name]) => name === 'read_canvas_features')).toBe(true)
  })
  it.each([['version_conflict', 409], ['patch_conflict', 409], ['operation_mismatch', 409], ['quota_exceeded', 422], ['asset_unavailable', 422], ['forbidden', 403]])('maps original saved rejection %s on command and reconciliation', async (code, status) => {
    dbResult({ error: { code, current_version: 9, message: 'secret' } })
    for (const response of [await command(post({ action: 'archive', expected_version: 1 }), ctx), await operation(get(), op)]) {
      expect(response.status).toBe(status); const out = await response.json(); expect(out.error.current_version).toBe(code === 'version_conflict' ? 9 : undefined)
      expect(out.error.message).not.toContain('secret')
    }
    expect(rpc).toHaveBeenLastCalledWith('canvas_operation', { p_site_id: site, p_operation_id: key })
  })
  it('rejects a wrong-target or arbitrary-route receipt as unknown, never success', async () => {
    dbResult(saved(2, clone)); const wrong = await command(post({ action: 'rename', title: 'New', expected_version: 1 }), ctx)
    expect(wrong.status).toBe(503); expect((await wrong.json()).error.code).toBe('unknown_outcome')
    dbResult({ ...saved(1), editor_path: 'https://elsewhere.test' }); expect((await operation(get(), op)).status).toBe(503)
  })
})