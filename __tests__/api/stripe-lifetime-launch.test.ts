/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { stages } from '@/config/lifetime-launch.json'
import terms from '@/config/lifetime-license-terms.json'
import { POST } from '@/app/api/licenses/launch/[plan]/route'

const mockCreate = jest.fn(), mockRpc = jest.fn()
jest.mock('stripe', () => jest.fn(() => ({ checkout: { sessions: { create: mockCreate } } })))
jest.mock('@/lib/supabase/server-client', () => ({ createServiceApiClient: () => ({ rpc: mockRpc }) }))
jest.mock('@/lib/redis/control-plane', () => ({ checkRateLimit: async () => ({ allowed: true }), hashRedisKeyPart: async () => 'test' }))

const env = process.env
const origin = 'http://localhost:3000'
const slot = randomUUID()
const ids = Object.fromEntries(stages.flatMap((stage,i) => ['founder','business'].map(plan =>
  [`${plan}_${stage.key}`, `price_${plan}${i}`])))
const buy = (plan = 'business', stage = '2', source = origin, accepted = terms.version) => POST(new Request(`${origin}/api/licenses/launch/${plan}`, {
  method: 'POST', headers: { origin: source, 'x-launch-stage': stage, ...(accepted && { 'x-accepted-lifetime-terms': accepted }) },
}), { params: Promise.resolve({ plan }) })

beforeEach(() => {
  process.env = { ...env, VERCEL_ENV: 'development', DIRECT_LICENSE_APP_ORIGIN: origin,
    STRIPE_SECRET_KEY: `sk_test_${randomUUID()}`, STRIPE_LIFETIME_LAUNCH_PRICES: JSON.stringify(ids),
    NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321', DIRECT_LICENSE_TEST_DATABASE_ORIGIN: 'http://localhost:54321' }
  mockRpc.mockReset().mockResolvedValueOnce({ data: [] })
  mockCreate.mockReset().mockResolvedValue({ url: 'https://checkout.stripe.com/example', id: 'cs_test_session',
    status: 'open', livemode: false, amount_total: 24900, currency: 'usd', expires_at: 1900000000 })
})
afterEach(() => { process.env = env })

it('issues one fixed-price URL only after the exact reservation is bound', async () => {
  mockRpc.mockResolvedValueOnce({ data: slot }).mockResolvedValueOnce({ data: true })
  expect((await buy()).status).toBe(200)
  expect(mockRpc).toHaveBeenCalledWith('reserve_lifetime_launch', {
    p_sku: 'foundry_lifetime', p_stage: 2, p_price: ids.business_product_hunt,
  })
  expect(mockCreate.mock.calls[0][0]).toMatchObject({ line_items: [{ price: ids.business_product_hunt, quantity: 1 }],
    metadata: { slot, stage: 'product_hunt', lifetime_terms_version: terms.version },
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: expect.stringContaining(`version ${terms.version}](${terms.url})`) } } })
  expect(mockRpc).toHaveBeenCalledWith('bind_lifetime_launch', expect.objectContaining({ p_id: slot, p_checkout: 'cs_test_session' }))
})
it.each(['', '1.0', 'unknown'])('rejects missing or mismatched agreement %s before reserving', async accepted => {
  expect((await buy('founder', '0', origin, accepted)).status).toBe(403)
  expect(mockRpc).not.toHaveBeenCalled()
  expect(mockCreate).not.toHaveBeenCalled()
})
it('never exposes an unbound URL', async () => {
  mockRpc.mockResolvedValueOnce({ data: slot }).mockResolvedValueOnce({ data: false })
  const response = await buy()
  expect(response.status).toBe(503)
  expect(await response.text()).toBe('')
})
it('rejects unknown plans, origins and stale stages without creating a checkout', async () => {
  expect((await buy('invalid')).status).toBe(403)
  expect((await buy('business','2','https://example.test')).status).toBe(403)
  mockRpc.mockResolvedValueOnce({ data: null })
  expect((await buy()).status).toBe(409)
  expect(mockCreate).not.toHaveBeenCalled()
})