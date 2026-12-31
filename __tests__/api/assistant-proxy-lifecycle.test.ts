/** @jest-environment node */
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { POST as receipt } from '@/app/api/robots/instance/assistant/tool-result/route'
import { POST, maxDuration } from '@/app/api/robots/instance/assistant/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { acquireOperationLeaseResult } from '@/lib/redis/operation-lease'

import { checkInstanceParent } from '@/lib/robots/inherited-instance-access.server'
import { canConfigureAsk } from '@/lib/robots/ask-effort-access.server'
jest.mock('@/lib/robots/ask-effort-access.server', () => ({ canConfigureAsk: jest.fn() }))
jest.mock('@/lib/robots/inherited-instance-access.server', () => ({ checkInstanceParent: jest.fn() }))
jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
jest.mock('@/lib/redis/operation-lease', () => ({
  ...jest.requireActual('@/lib/redis/operation-lease'),
  acquireOperationLeaseResult: jest.fn(),
}))

const previousUrl = process.env.API_SERVER_URL
const previousKey = process.env.SERVICE_API_KEY
const release = jest.fn().mockResolvedValue(undefined)
const getSession = jest.fn()
const userAccess = () => ({ userId: 'verified-user', role: 'owner', supabase: { auth: { getSession } } })
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(checkInstanceParent).mockResolvedValue(true)
  jest.mocked(canConfigureAsk).mockResolvedValue(true)
  release.mockResolvedValue(undefined)
  process.env.API_SERVER_URL = 'http://localhost:3001'
  delete process.env.SERVICE_API_KEY
  getSession.mockResolvedValue({ data: { session: { access_token: 'verified-token', user: { id: 'verified-user' } } }, error: null })
  ;(requireSiteAccess as jest.Mock).mockResolvedValue(userAccess())
  ;(acquireOperationLeaseResult as jest.Mock).mockResolvedValue({ status: 'acquired', lease: { release } })
})
afterAll(() => {
  if (previousUrl === undefined) delete process.env.API_SERVER_URL
  else process.env.API_SERVER_URL = previousUrl
  if (previousKey === undefined) delete process.env.SERVICE_API_KEY
  else process.env.SERVICE_API_KEY = previousKey
})

function request(body = JSON.stringify({ site_id: 'site', user_id: 'forged-user', message: 'hello' })) {
  return new NextRequest('http://localhost:3000/api/robots/instance/assistant', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', authorization: 'Bearer test-token' }, body,
  })
}

it('never sends a Desktop turn to the unscoped assistant or accepts extra receipt fields', async () => {
  const body = { workspace_provider: 'desktop', activity: 'ask', instance_id: randomUUID(), site_id: randomUUID(),
    request_id: randomUUID(), proof: randomUUID(), message: 'List files' }
  expect((await POST(request(JSON.stringify(body)))).status).toBe(400)
  expect((await receipt(request(JSON.stringify(body)))).status).toBe(400)
  expect(checkInstanceParent).not.toHaveBeenCalled()
})

it('rechecks the owner before relaying a Desktop receipt', async () => {
  const body = { site_id: randomUUID(), instance_id: randomUUID(), proof: randomUUID() }
  jest.mocked(checkInstanceParent).mockResolvedValue(false)
  expect((await receipt(request(JSON.stringify(body)))).status).toBe(403)
  expect(checkInstanceParent).toHaveBeenCalledWith(expect.anything(), body.instance_id, body.site_id, 'verified-user')
})

it('keeps Desktop Ask and the continuation on their dedicated authenticated paths', async () => {
  const target = { site_id: randomUUID(), instance_id: randomUUID(), proof: randomUUID() }
  const start = { ...target, activity: 'ask', message: 'Read', request_id: randomUUID(), workspace_provider: 'desktop' }
  const stream = () => new Response('event: accepted\n\n', { headers: { 'content-type': 'text/event-stream' } })
  const req = request(JSON.stringify(start))
  req.nextUrl.pathname += '/desktop'
  jest.mocked(fetch).mockResolvedValueOnce(stream()).mockResolvedValueOnce(stream())
  expect(await (await POST(req)).text()).toBe('event: accepted\n\n')
  expect(await (await receipt(request(JSON.stringify(target)))).text()).toBe('event: accepted\n\n')
  const calls = jest.mocked(fetch).mock.calls
  expect(calls.map(([url]) => String(url))).toEqual(['desktop', 'tool-result'].map(path =>
    `http://localhost:3001/api/robots/instance/assistant/${path}`))
  expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ ...start, user_id: 'verified-user' })
  expect(JSON.parse(String(calls[1][1]?.body))).toEqual(target)
})

it.each([null, 'High', 2, ['low'], {}, ''])('rejects invalid effort %j before forwarding', async reasoning_effort => {
  const result = await POST(request(JSON.stringify({ site_id: 'site', activity: 'ask', reasoning_effort })))
  expect(result.status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

it.each([{ activity: 'plan' }, { instance_node_id: 'node' }, { screen_context: {} }, { resource_context: {} },
  { execution_mode: 'harness' }, { system_prompt: 'plan' }, { expected_results_amount: 2 }])(
  'keeps effort off restricted targets %j', async extra => {
    const result = await POST(request(JSON.stringify({ site_id: 'site', activity: 'ask', reasoning_effort: 'low', ...extra })))
    expect(result.status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

it('checks configuration and owner access and preserves effort and support on the connector route', async () => {
  const id = 'abc10000-0000-4000-8000-000000000001'
  const body = { site_id: 'site', activity: 'ask', reasoning_effort: 'high', connector_id_hint: id, instance_id: id }
  jest.mocked(canConfigureAsk).mockResolvedValueOnce(false)
  expect((await POST(request(JSON.stringify(body)))).status).toBe(403)
  expect(fetch).not.toHaveBeenCalled()
  jest.mocked(fetch).mockResolvedValueOnce(new Response(null, { headers: { 'x-ask-effort-supported': 'false' } }))
  const result = await POST(request(JSON.stringify(body)))
  expect(checkInstanceParent).toHaveBeenCalledWith(expect.anything(), id, 'site', 'verified-user')
  expect(result.headers.get('x-ask-effort-supported')).toBe('false')
  expect(JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)).toMatchObject(body)
})

it('does not forward demo turns even with an authenticated workspace session', async () => {
  const req = request()
  req.headers.set('cookie','market_fit_demo_site_id=demo-habituall')
  const response = await POST(req)
  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ execution_started:false, error:{ code:'DEMO_READ_ONLY' } })
  expect(requireSiteAccess).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('preserves authenticated SSE bytes/metadata and uses a stream-length execution lease', async () => {
  const bytes = 'event: error\ndata: {"success":false,"error":{"message":"Failed safely"}}\n\n'
  ;(fetch as jest.Mock).mockResolvedValue(new Response(bytes, { headers: {
    'content-type': 'text/event-stream', 'x-assistant-stream-version': '1', 'x-workflow-run-id': 'run',
  } }))
  const result = await POST(request())
  expect(maxDuration).toBe(800)
  expect(result.headers.get('x-assistant-stream-version')).toBe('1')
  expect(result.headers.get('x-workflow-run-id')).toBe('run')
  expect(await result.text()).toBe(bytes)
  expect(acquireOperationLeaseResult).toHaveBeenCalledWith('assistant-execution', 'site', 815_000, 1, { renewAutomatically: false })
  expect(release).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = (fetch as jest.Mock).mock.calls[0]
  expect(url.toString()).toBe('http://localhost:3001/api/robots/instance/assistant')
  expect(JSON.parse(options.body).user_id).toBe('verified-user')
  expect(options.headers.get('authorization')).toBe('Bearer verified-token')
  expect(options.redirect).toBe('error')
})

it.each([401, 403])('does not forward requests rejected by site authorization (%s)', async status => {
  ;(requireSiteAccess as jest.Mock).mockResolvedValue({ error: NextResponse.json({ error: 'Denied' }, { status }) })
  const response = await POST(request())
  expect(response.status).toBe(status)
  expect(response.headers.get('x-assistant-not-started')).toBe(status === 401 ? '1' : null)
  expect(fetch).not.toHaveBeenCalled()
  expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})

it('never forwards a not-started marker supplied by an already contacted executor', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 401, headers: { 'x-assistant-not-started': '1' } }))
  const response = await POST(request())
  expect(response.status).toBe(401)
  expect(response.headers.has('x-assistant-not-started')).toBe(false)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('does not retry a scoped turn against the old unscoped assistant API', async () => {
  ;(fetch as jest.Mock).mockResolvedValue(new Response(null, { status: 404 }))
  const result = await POST(request(JSON.stringify({ site_id: 'site', instance_id: 'abba0000-0000-4000-8000-000000000002',
    message: 'List tables', connector_id_hint: 'abba0000-0000-4000-8000-000000000001' })))
  expect(result.status).toBe(404)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect((fetch as jest.Mock).mock.calls[0][0].pathname).toBe('/api/robots/instance/assistant/connector')
})

it('does not admit or forward an existing instance run based on an explicit read grant', async () => {
  jest.mocked(checkInstanceParent).mockResolvedValue(false)
  const response = await POST(request(JSON.stringify({ site_id: 'site', instance_id: 'instance' })))
  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({ execution_started: false })
  expect(checkInstanceParent).toHaveBeenCalledWith(expect.anything(), 'instance', 'site')
  expect(fetch).not.toHaveBeenCalled()
  expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})

it('pins an editor Ask to the ordinary API without falling back to an unbound chat', async () => {
  const resource_context = { type: 'canvas', id: 'abba0000-0000-4000-8000-000000000001', version: 4, read_only: true, selection: [] }
  ;(fetch as jest.Mock).mockResolvedValueOnce(new Response(null, { status: 404 }))
  const response = await POST(request(JSON.stringify({ site_id: 'site', message: 'Inspect this revision', resource_context })))
  expect(response.status).toBe(404)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = (fetch as jest.Mock).mock.calls[0]
  expect(url.pathname).toBe('/api/robots/instance/assistant')
  expect(JSON.parse(options.body).resource_context).toEqual(resource_context)
})

it('forwards pinned Ask once with its exact turn and private SSE, never browser overrides for Canvas tools', async () => {
  const resource_context = { type: 'canvas', id: 'abba0000-0000-4000-8000-000000000001', version: 7, read_only: false, selection: [] }
  const turn = { site_id: 'site', instance_id: 'instance', request_id: 'second', message: 'Repeat my instruction', resource_context }
  const bytes = 'event: completed\ndata: {"success":true,"data":{"resource_private":true,"assistant_response":"Private"}}\n\n'
  jest.mocked(fetch).mockResolvedValueOnce(new Response(bytes, { headers: { 'content-type': 'text/event-stream' } }))
  const result = await POST(request(JSON.stringify({ ...turn, tool_overrides: { canvas: true, resolve_canvas_by_title: true,
    read_screen_context: true, write_on_canvas: true, transcribe_canvas_video: true, unrelated: false } })))
  expect(await result.text()).toBe(bytes)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, options] = (fetch as jest.Mock).mock.calls[0]
  expect(url.pathname).toBe('/api/robots/instance/assistant')
  expect(JSON.parse(options.body)).toEqual({ ...turn, user_id: 'verified-user', tool_overrides: { unrelated: false } })
})

it('never forwards Canvas source as an editor hint', async () => {
  const resource_context = { type: 'canvas', id: 'abba0000-0000-4000-8000-000000000001', version: 1, read_only: false, selection: [], html: '<b>Private</b>' }
  const response = await POST(request(JSON.stringify({ site_id: 'site', message: 'Inspect', resource_context })))
  expect(response.status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects malformed input before auth or upstream execution', async () => {
  expect((await POST(request('{'))).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
  expect(requireSiteAccess).not.toHaveBeenCalled()
})

it.each([
  [{ 'content-type': 'application/json' }, 403],
  [{ 'content-type': 'application/json', origin: 'https://other.example.test' }, 403],
  [{ 'content-type': 'application/json', origin: 'http://localhost:3000', 'sec-fetch-site': 'cross-site' }, 403],
  [{ 'content-type': 'text/plain', origin: 'http://localhost:3000' }, 415],
] as [Record<string, string>, number][])('rejects untrusted interactive admissions before using the cookie session', async (headers, status) => {
  const req = new NextRequest('http://localhost:3000/api/robots/instance/assistant', { method: 'POST', headers, body: '{}' })
  expect((await POST(req)).status).toBe(status)
  expect(requireSiteAccess).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  { connector_id_hint: 'supabase' },
  { connector_id_hint: 'abba0000-0000-4000-8000-000000000001' },
  { connector_id_hint: 'abba0000-0000-4000-8000-000000000001', instance_id: 'abba0000-0000-4000-8000-000000000002', instance_node_id: 'node' },
])('rejects an invalid account-scoped turn without acquiring a lease', async filter => {
  expect((await POST(request(JSON.stringify({ site_id: 'site', message: 'hello', ...filter })))).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
  expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})

it.each([
  ['contended', 409, 'ASSISTANT_EXECUTION_BUSY'],
  ['unavailable', 503, 'ASSISTANT_ADMISSION_UNAVAILABLE'],
])('distinguishes %s admission without starting work', async (status, httpStatus, code) => {
  ;(acquireOperationLeaseResult as jest.Mock).mockResolvedValueOnce({ status })
  const result = await POST(request())
  expect(result.status).toBe(httpStatus)
  expect(result.headers.get('retry-after')).toBe('5')
  expect(await result.json()).toMatchObject({ success: false, execution_started: false, error: { code } })
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['contended', 'unavailable'])('releases instance admission if global admission is %s', async status => {
  ;(acquireOperationLeaseResult as jest.Mock)
    .mockResolvedValueOnce({ status: 'acquired', lease: { release } })
    .mockResolvedValueOnce({ status })
  const result = await POST(request())
  expect(result.status).toBe(503)
  expect(release).toHaveBeenCalledTimes(1)
  expect(fetch).not.toHaveBeenCalled()
})

it('releases both leases on an upstream startup failure', async () => {
  ;(fetch as jest.Mock).mockRejectedValue(new Error('offline'))
  const response = await POST(request())
  expect(response.status).toBe(502)
  expect(await response.json()).not.toHaveProperty('execution_started')
  expect(release).toHaveBeenCalledTimes(2)
})

it('forwards the browser submission ID unchanged and preserves a nonterminal replay acknowledgement', async () => {
  const requestId = 'browser-submission-1'
  const acknowledgement = { replayed: true, code: 'ASSISTANT_REQUEST_RECORDED', action_status: 'running' }
  ;(fetch as jest.Mock).mockResolvedValue(Response.json(acknowledgement, { status: 202 }))
  const response = await POST(request(JSON.stringify({ site_id: 'site', message: 'Hello', request_id: requestId })))
  expect(JSON.parse((fetch as jest.Mock).mock.calls[0][1].body)).toMatchObject({ request_id: requestId, user_id: 'verified-user' })
  expect(response.status).toBe(202)
  expect(await response.json()).toEqual(acknowledgement)
  expect(release).toHaveBeenCalledTimes(2)
})

it('disconnects upstream and releases both leases even when upstream cancellation stalls', async () => {
  const cancel = jest.fn(() => new Promise<void>(() => {}))
  ;(fetch as jest.Mock).mockResolvedValue(new Response(new ReadableStream({ cancel })))
  const result = await POST(request())
  await result.body!.cancel()
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(release).toHaveBeenCalledTimes(2)
  expect((fetch as jest.Mock).mock.calls[0][1].signal.aborted).toBe(true)
})

it('bounds a stalled response independently of upstream headers and platform limits', async () => {
  jest.useFakeTimers()
  try {
    ;(fetch as jest.Mock).mockResolvedValue(new Response(new ReadableStream()))
    const result = await POST(request())
    const pending = result.text()
    const assertion = expect(pending).rejects.toThrow('Response stream timed out')
    await jest.advanceTimersByTimeAsync(790_000)
    await assertion
    expect(release).toHaveBeenCalledTimes(2)
    expect((fetch as jest.Mock).mock.calls[0][1].signal.aborted).toBe(true)
    expect(jest.getTimerCount()).toBe(0)
  } finally { jest.useRealTimers() }
})

it('includes authorization time in the overall response budget', async () => {
  jest.useFakeTimers()
  try {
    ;(requireSiteAccess as jest.Mock).mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 30_000)
      return userAccess()
    })
    ;(fetch as jest.Mock).mockResolvedValue(new Response(new ReadableStream()))
    const result = await POST(request())
    const assertion = expect(result.text()).rejects.toThrow('Response stream timed out')
    await jest.advanceTimersByTimeAsync(760_000)
    await assertion
    expect(release).toHaveBeenCalledTimes(2)
    expect(jest.getTimerCount()).toBe(0)
  } finally { jest.useRealTimers() }
})

it('derives upstream authentication for cookie-only browser requests and strips unverified keys', async () => {
  ;(fetch as jest.Mock).mockResolvedValue(new Response('done'))
  const input = new NextRequest('http://localhost:3000/api/robots/instance/assistant', {
    method: 'POST', headers: { cookie: 'session', origin: 'http://localhost:3000', 'content-type': 'application/json', 'x-api-key': 'unverified-key' },
    body: JSON.stringify({ site_id: 'site', message: 'hello' }),
  })
  const response = await POST(input)
  expect(await response.text()).toBe('done')
  const headers = (fetch as jest.Mock).mock.calls[0][1].headers
  expect(headers.get('authorization')).toBe('Bearer verified-token')
  expect(headers.has('x-api-key')).toBe(false)
})

it.each([
  { data: { session: null }, error: null },
  { data: { session: { access_token: 'token', user: { id: 'other-user' } } }, error: null },
  { data: { session: null }, error: { message: 'expired' } },
])('rejects invalid user sessions before admission or forwarding', async session => {
  getSession.mockResolvedValueOnce(session)
  expect((await POST(request())).status).toBe(401)
  expect(fetch).not.toHaveBeenCalled()
  expect(acquireOperationLeaseResult).not.toHaveBeenCalled()
})

it('preserves the explicitly verified internal-service path without requiring a browser session', async () => {
  process.env.SERVICE_API_KEY = 'test-service-key'
  ;(fetch as jest.Mock).mockResolvedValue(new Response('done'))
  const input = request()
  input.headers.set('x-api-key', 'test-service-key')
  const response = await POST(input)
  await response.text()
  expect(requireSiteAccess).not.toHaveBeenCalled()
  expect(getSession).not.toHaveBeenCalled()
  expect((fetch as jest.Mock).mock.calls[0][1].headers.get('x-api-key')).toBe('test-service-key')
})

it('distinguishes an unavailable admission check from an ambiguous forwarded request', async () => {
  jest.mocked(requireSiteAccess).mockRejectedValueOnce(new Error('Unavailable'))
  const response = await POST(request())
  expect(response.status).toBe(502)
  expect(await response.json()).toMatchObject({ execution_started: false })
  expect(fetch).not.toHaveBeenCalled()
})
