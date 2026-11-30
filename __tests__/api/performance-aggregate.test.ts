/** @jest-environment node */

import { NextRequest } from 'next/server'
import { GET as batch } from '@/app/api/dashboard/performance/route'
import { GET as contacted } from '@/app/api/performance/leads-contacted/route'
import { GET as engagement } from '@/app/api/performance/leads-in-conversation/route'
import { GET as overview } from '@/app/api/performance/metrics-overview/route'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { getCachedJson } from '@/lib/redis/control-plane'
import { markAnalyticsRequestAuthorized } from '@/lib/auth/api-analytics-access'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
let mockRedisEnabled = false
jest.mock('@/lib/redis/upstash-rest', () => ({ isRedisConfigured: () => mockRedisEnabled }))
jest.mock('@/lib/redis/control-plane', () => ({
  getCachedJson: jest.fn(), hashRedisKeyPart: jest.fn(async (value: string) => value),
  checkRateLimit: jest.fn(async () => ({ allowed: true })),
}))

const SITE = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const SEGMENT = '00000000-0000-4000-8000-000000000003'
const rpc = jest.fn()
const abortSignal = jest.fn()
const getUser = jest.fn()
const accessRpc = jest.fn()
const from = jest.fn()

function report() {
  return {
    current: { contacted: 1201, engagement: 3, leadsCreated: 2, conversations: 4, tasks: 5, meetings: 6, sales: 7 },
    previous: { contacted: 1000, engagement: 2, leadsCreated: 0, conversations: 0, tasks: 0, meetings: 0, sales: 0 },
    chartData: [
      { date: '2026-11-01', engagement: 3, leadsCreated: 2, conversations: 4, tasks: 5, meetings: 6, sales: 7 },
      { date: '2026-11-02', engagement: 1, leadsCreated: 0, conversations: 0, tasks: 0, meetings: 0, sales: 0 },
    ],
  }
}

function request(extra = '', cookies = true) {
  return new NextRequest(`https://example.test/api/dashboard/performance?siteId=${SITE}&startDate=2026-11-01&endDate=2026-11-02&group=outcomes${extra}`, {
    headers: cookies ? { cookie: 'session=test' } : {},
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockRedisEnabled = false
  getUser.mockResolvedValue({ data: { user: { id: 'trusted-user' } }, error: null })
  accessRpc.mockImplementation(async (name: string) => ({ data: name === 'current_user_site_role' ? 'owner' : false, error: null }))
  ;(createClient as jest.Mock).mockResolvedValue({ auth: { getUser }, rpc: accessRpc })
  abortSignal.mockImplementation(async () => ({ data: report(), error: null }))
  rpc.mockReturnValue({ abortSignal })
  ;(createServiceClient as jest.Mock).mockResolvedValue({ rpc, from })
})

it('loads all five outcome consumers using exactly one RPC even without Redis', async () => {
  const response = await batch(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    'leads-contacted': { actual: 1201, percentChange: 20.1 },
    'leads-in-conversation': { actual: 3, percentChange: 50 },
    meetings: { actual: 6 }, sales: { actual: 7 },
    'metrics-overview': { actual: 27, chartData: report().chartData, breakdown: { engagement: 3 } },
  })
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('read_performance_report', {
    p_site_id: SITE, p_start: '2026-11-01T00:00:00.000Z',
    p_end: '2026-11-02T23:59:59.999Z', p_segment_id: null,
  })
  expect(abortSignal.mock.calls[0][0]).toBeInstanceOf(AbortSignal)
  expect(from).not.toHaveBeenCalled()
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
})

it('coalesces direct metrics, ignoring client userId and group, but preserves distinct-lead totals', async () => {
  const responses = await Promise.all([contacted(request('&userId=forged')), engagement(request()), overview(request())])
  expect(responses.every(response => response.ok)).toBe(true)
  expect((await responses[1].json()).actual).toBe(3)
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('partitions concurrent reads by site, segment, dates and authenticated actor', async () => {
  const requests = [request(), request(`&segmentId=${SEGMENT}`), request(), request()]
  requests[2].nextUrl.searchParams.set('siteId', OTHER)
  requests[3].nextUrl.searchParams.set('startDate', '2026-11-01T01:00:00Z')
  await Promise.all(requests.map(req => contacted(new NextRequest(req.nextUrl, { headers: req.headers }))))
  expect(rpc).toHaveBeenCalledTimes(4)
  expect(rpc).toHaveBeenCalledWith('read_performance_report', expect.objectContaining({ p_segment_id: SEGMENT }))
  rpc.mockClear()
  getUser.mockResolvedValueOnce({ data: { user: { id: 'actor-a' } }, error: null })
    .mockResolvedValueOnce({ data: { user: { id: 'actor-b' } }, error: null })
  await Promise.all([contacted(request()), contacted(request())])
  expect(rpc).toHaveBeenCalledTimes(2)
})

it.each([401, 403])('denies %i before reading caches or elevated data', async status => {
  if (status === 403) accessRpc.mockResolvedValue({ data: null, error: null })
  const response = await contacted(request('', status !== 401))
  expect(response.status).toBe(status)
  expect(createServiceClient).not.toHaveBeenCalled()
  expect(getCachedJson).not.toHaveBeenCalled()
})

it('retains the location restriction gate', async () => {
  accessRpc.mockImplementation(async (name: string) => ({ data: name === 'current_user_site_role' ? 'owner' : true, error: null }))
  const response = await contacted(request())
  expect(response.status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
})

it('rechecks global location restrictions before reusing a successful report scope', async () => {
  expect((await batch(request())).status).toBe(200)
  rpc.mockClear()
  accessRpc.mockImplementation(async (name: string) => ({
    data: name === 'current_user_site_role' ? 'owner' : name === 'current_user_has_location_restrictions', error: null,
  }))
  expect((await batch(request())).status).toBe(403)
  expect((await contacted(request())).status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
})

it('does not treat a site-only internal marker as global location authorization', async () => {
  const req = request()
  markAnalyticsRequestAuthorized(req, 'trusted-user')
  accessRpc.mockImplementation(async (name: string) => ({
    data: name === 'current_user_site_role' ? 'owner' : name === 'current_user_has_location_restrictions', error: null,
  }))
  expect((await contacted(req)).status).toBe(403)
  expect(rpc).not.toHaveBeenCalled()
})

it('denies global restrictions even when Redis contains a warm batch', async () => {
  mockRedisEnabled = true
  ;(getCachedJson as jest.Mock).mockResolvedValue({ 'leads-contacted': { actual: 1201 } })
  accessRpc.mockImplementation(async (name: string) => ({
    data: name === 'current_user_site_role' ? 'owner' : name === 'current_user_has_location_restrictions', error: null,
  }))
  expect((await batch(request())).status).toBe(403)
  expect((await contacted(request())).status).toBe(403)
  expect(getCachedJson).not.toHaveBeenCalled()
  expect(rpc).not.toHaveBeenCalled()
})

it('rejects sub-millisecond bounds instead of silently changing their meaning', async () => {
  const req = request()
  req.nextUrl.searchParams.set('endDate', '2026-11-02T00:00:00.123456Z')
  expect((await contacted(new NextRequest(req.nextUrl, { headers: req.headers }))).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
})

it.each(['&segmentId=invalid', `&siteId=${OTHER}`, '&startDate=2026-11-01', `&segmentId=${SEGMENT}&segmentId=all`])(
  'rejects malformed or ambiguous filters %s', async extra => {
    expect((await contacted(request(extra))).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  },
)

it.each(['PGRST202', '57014'])('reports %s without an expensive fallback or leaked details; retry runs again', async code => {
  abortSignal.mockResolvedValue({ data: null, error: { code, message: 'private database details' } })
  const response = await contacted(request())
  expect(response.status).toBe(code === 'PGRST202' ? 503 : 500)
  expect(await response.text()).not.toContain('private database details')
  abortSignal.mockResolvedValue({ data: report(), error: null })
  expect((await contacted(request())).status).toBe(200)
  expect(rpc).toHaveBeenCalledTimes(2)
  expect(from).not.toHaveBeenCalled()
})

it.each([null, {}, { ...report(), chartData: [] }, { ...report(), current: { ...report().current, contacted: -1 } }])(
  'rejects incomplete or malformed aggregates rather than publishing zero metrics', async data => {
    abortSignal.mockResolvedValue({ data, error: null })
    expect((await contacted(request())).status).toBe(500)
  },
)