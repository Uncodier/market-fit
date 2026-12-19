/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { POST } from '@/app/api/whatsapp-setup/route'
import { createServiceClient } from '@/lib/supabase/server'
import { requireSiteAccess } from '@/lib/auth/api-site-access'

jest.mock('@/lib/supabase/server', () => ({ createServiceClient: jest.fn() }))
jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))
const siteId = randomUUID()
const from = jest.fn(), rpc = jest.fn(), projection = jest.fn()
const send = (extra = {}) => POST(new Request('https://app.example.test/api/whatsapp-setup', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ siteId, setupType: 'new_number', country: 'SG', ...extra }),
}))
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(requireSiteAccess).mockResolvedValue({ role: 'admin' } as any)
  jest.mocked(createServiceClient).mockResolvedValue({ from, rpc } as any)
  rpc.mockReturnValue({ abortSignal: projection })
})

it('denies nonmanagers before elevated access', async () => {
  jest.mocked(requireSiteAccess).mockResolvedValue({ error: new Response(null, {status: 403}) } as any)
  expect((await send()).status).toBe(403)
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.any(Request), siteId, { requireManager: true, requireGlobalLocationAccess: true })
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each([
  [{ data: { effective_plan: 'commission', legacy_channels_allowed: false } }, 403], // expired credits binding
  [{ data: { effective_plan: 'credits', legacy_channels_allowed: true } }, 403],
  [{ data: { effective_plan: 'engine' } }, 503],
  [{ data: null, error: {} }, 503],
])('never queues a task when projected eligibility is denied or ambiguous', async (result, status) => {
  projection.mockResolvedValue(result)
  expect((await send({ legacy_channels_allowed: true, user_id: randomUUID() })).status).toBe(status)
  expect(rpc).toHaveBeenCalledWith('get_site_licensed_resources', { p_site_id: siteId })
  expect(from).not.toHaveBeenCalled()
})

it('uses the authorized site and server-side site name when queueing a permitted task', async () => {
  projection.mockResolvedValue({data: {effective_plan: 'engine', legacy_channels_allowed: true}})
  const insert = jest.fn().mockReturnValue({select: () => ({single: () => ({data: {id: randomUUID()}})})})
  const eq = jest.fn().mockReturnValue({single: () => ({data: {name: 'Actual site'}})})
  from.mockImplementation(t => t === 'sites' ? {select: () => ({eq})} : {insert})
  expect((await send({siteName: 'Wrong site'})).status).toBe(200)
  expect(eq).toHaveBeenCalledWith('id', siteId)
  expect(insert).toHaveBeenCalledWith([expect.objectContaining({site_id: siteId, title: 'WhatsApp Business Setup: Actual site'})])
})