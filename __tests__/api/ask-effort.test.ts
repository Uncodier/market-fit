/** @jest-environment node */
import { randomBytes, randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { GET, PATCH } from '@/app/api/robots/instance/effort/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { readWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/permissions/workspace-screen-scope', () => ({ readWorkspaceScreenScope: jest.fn() }))

const site = randomUUID(), user = randomUUID(), id = randomUUID()
const token = randomBytes(24).toString('hex')
const getSession = jest.fn()
const previousUrl = process.env.API_SERVER_URL
const api = 'https://api.test'
const origin = 'https://workspace.test'
function request(value?: unknown, actor = user, instance: string | null = id) {
  const query = new URLSearchParams({ site_id: site, user_id: actor })
  if (instance) query.set('instance_id', instance)
  return new NextRequest(`${origin}/api/robots/instance/effort?${query}`, value === undefined ? {} : {
    method: 'PATCH', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ reasoning_effort: value }),
  })
}

const query = { select: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
const from = jest.fn(() => query), rpc = jest.fn()
const scope = { role: 'collaborator' as const, status: 'ready' as const, blockedScreens: [], locationRestricted: false }

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(fetch).mockReset()
  process.env.API_SERVER_URL = api
  getSession.mockResolvedValue({ data: { session: { user: { id: user }, access_token: token } } })
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ userId: user, role: scope.role, supabase: { from, rpc, auth: { getSession } } })
  jest.mocked(readWorkspaceScreenScope).mockResolvedValue(scope)
  rpc.mockResolvedValue({ data: true })
})

afterAll(() => {
  if (previousUrl === undefined) delete process.env.API_SERVER_URL
  else process.env.API_SERVER_URL = previousUrl
})

it.each([true, false])(
  'uses only the authenticated API tools capability (%s), never historical model names', async supported => {
    query.maybeSingle.mockResolvedValueOnce({ data: { reasoning_effort: 'medium' } })
    jest.mocked(fetch).mockResolvedValueOnce(Response.json({ supported, brain: supported, model: 'private/model' }))
    const incoming = request()
    incoming.headers.set('authorization', `Bearer ${randomUUID()}`)
    incoming.headers.set('x-api-key', randomUUID())
    const result = await GET(incoming)
    expect(result.headers.get('cache-control')).toContain('no-store')
    expect(await result.json()).toEqual({ reasoning_effort: 'medium', supported, brain: supported })
    expect(from).toHaveBeenCalledTimes(1)
    expect(from).toHaveBeenNthCalledWith(1, 'remote_instances')
    expect(query.eq.mock.calls.slice(0, 4)).toEqual([['site_id', site], ['user_id', user], ['id', id], ['is_archived', false]])
    expect(fetch).toHaveBeenCalledWith(new URL(`${api}/api/robots/instance/assistant/effort?site_id=${site}`), {
      headers: { authorization: `Bearer ${token}` }, redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal),
    })
  })

it('keeps support unknown on discovery failure, malformed hints, or a stale upstream session', async () => {
  jest.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ supported: false }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ supported: 'false' }))
  for (let i = 0; i < 4; i++) {
    if (i === 3) getSession.mockResolvedValueOnce({ data: { session: { user: { id: randomUUID() }, access_token: token } } })
    query.maybeSingle.mockResolvedValueOnce({ data: { reasoning_effort: 'high' } })
    expect(await (await GET(request())).json()).toEqual({ reasoning_effort: 'high' })
  }
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('does not forward a session to an invalid destination or before verifying instance ownership', async () => {
  query.maybeSingle.mockResolvedValueOnce({ data: null })
  expect((await GET(request())).status).toBe(404)
  process.env.API_SERVER_URL = 'http://insecure.test'
  expect(await (await GET(request(undefined, user, null))).json()).toEqual({ reasoning_effort: null })
  expect(fetch).not.toHaveBeenCalled()
})

it('only returns the confirmed scoped write', async () => {
  query.maybeSingle.mockResolvedValueOnce({ data: { reasoning_effort: 'high' } })
  expect(await (await PATCH(request('high'))).json()).toEqual({ reasoning_effort: 'high' })
  expect(rpc).toHaveBeenCalledWith('user_can', { p_site_id: site, p_command: 'update' })
  expect(from).toHaveBeenCalledWith('remote_instances')
  expect(query.update).toHaveBeenCalledWith({ reasoning_effort: 'high' })
  expect(query.eq.mock.calls).toEqual([['site_id', site], ['user_id', user], ['id', id], ['is_archived', false]])
  query.maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { reasoning_effort: 'low' } })
  expect((await PATCH(request('high'))).status).toBe(404)
  expect((await PATCH(request('high'))).status).toBe(503)
  expect(fetch).not.toHaveBeenCalled()
})

it('permits a draft only after checking configuration permission, without writing or looking up an instance', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({ supported: true }))
  expect(await (await GET(request(undefined, user, null))).json()).toEqual({ reasoning_effort: null, supported: true })
  expect((await PATCH(request('low', user, null))).status).toBe(400)
  expect(from).not.toHaveBeenCalled()
})

it('fails closed on invalid, stale, denied, cross-site and demo requests', async () => {
  expect((await PATCH(request(null))).status).toBe(400)
  expect((await PATCH(request('maximum'))).status).toBe(400)
  expect((await PATCH(request('medium', randomUUID()))).status).toBe(403)
  const cross = request('medium')
  cross.headers.set('origin', 'https://other.test')
  expect((await PATCH(cross)).status).toBe(403)
  const demo = request('medium')
  demo.cookies.set('market_fit_demo_site_id', 'demo-test')
  expect((await PATCH(demo)).status).toBe(403)
  rpc.mockResolvedValueOnce({ data: false })
  expect((await GET(request())).status).toBe(403)
  jest.mocked(readWorkspaceScreenScope).mockResolvedValueOnce({ ...scope, blockedScreens: ['aiWorkspace'] })
  expect((await PATCH(request('low'))).status).toBe(403)
  expect(from).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})