/** @jest-environment node */
import { NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { middleware } from '@/app/middleware'
import { getMiddlewareUser } from '@/lib/supabase/middleware-client'
import { createServiceClient } from '@/lib/supabase/server'
import { RECEIPT_COOKIE, RECEIPT_PATH } from '@/lib/licenses/receipt-reference'
import { readReceipt } from '@/app/licenses/success/receipt.server'
import { shouldUseLayout, shouldUseWorkspaceProviders } from '@/app/config/routes'
import { resolveSetPasswordRedirect } from '@/lib/auth/post-auth-redirect'
import LicenseReceiptPage from '@/app/licenses/success/page'
import { renderToStaticMarkup } from 'react-dom/server'

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/supabase/middleware-client', () => ({ getMiddlewareUser: jest.fn(), copyResponseCookies: jest.fn((_source, target) => target) }))
jest.mock('@/lib/supabase/server', () => ({ createServiceClient: jest.fn() }))
jest.mock('@/lib/redis/api-admission', () => ({ enforceApiAdmission: jest.fn() }))
jest.mock('@/lib/auth/enforce-screen-access', () => ({ resolveBlockedScreenRedirect: jest.fn() }))

const reference = 'cs_test_012345678901234567890123456789'
const req = (path: string) => new NextRequest(`https://app.example.test${path}`)
let cookie: string | undefined
const rpc = jest.fn()
beforeEach(() => {
  jest.clearAllMocks(); cookie = undefined
  jest.mocked(createServiceClient).mockResolvedValue({ rpc })
  jest.mocked(cookies).mockImplementation(async () => ({ get: (name: string) => name === RECEIPT_COOKIE && cookie ? { value: cookie } : undefined }) as Awaited<ReturnType<typeof cookies>>)
  jest.mocked(getMiddlewareUser).mockResolvedValue({ user: null, lookupFailed: false })
})

async function checkout() {
  const redirect = await middleware(req(`${RECEIPT_PATH}?session_id=${reference}&email=ignored`))
  expect(redirect.status).toBe(303)
  const location = new URL(redirect.headers.get('location')!)
  expect(location.pathname).toBe(RECEIPT_PATH)
  expect(location.searchParams.has('session_id')).toBe(false); expect(location.searchParams.has('email')).toBe(false)
  expect(redirect.headers.get('location')).not.toContain(reference)
  const saved = redirect.cookies.get(RECEIPT_COOKIE)!
  expect(saved).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 300, path: RECEIPT_PATH })
  cookie = saved.value
  return location.searchParams.get('receipt')
}

it('checks only the allowlisted receipt scalar, privately with no account/tenant data or browser settlement', async () => {
  const nonce = await checkout()
  rpc.mockResolvedValue({ data: 'foundry_lifetime', error: null })
  expect(await readReceipt(nonce)).toBe('foundry_lifetime')
  expect(createServiceClient).toHaveBeenCalledWith(true, { access: 'public' })
  expect(rpc.mock.calls).toEqual([['get_direct_license_receipt', { p_checkout_session_id: reference }]])
  expect(getMiddlewareUser).not.toHaveBeenCalled()
})

it('does not report success from a query parameter, unmatched tab, expired cookie, bad input, unknown SKU or failed read', async () => {
  const first = await checkout(); const second = await checkout()
  for (const wrong of [first, [second], reference, undefined, 'engine_lifetime']) expect(await readReceipt(wrong)).toBeNull()
  expect(createServiceClient).not.toHaveBeenCalled()
  for (const reply of [{ data: null, error: null }, { data: { sku: 'engine_lifetime', email: 'private' }, error: null },
    { data: 'unrecognized', error: null }, { data: 'engine_lifetime', error: { message: 'private' } }]) {
    rpc.mockResolvedValueOnce(reply); expect(await readReceipt(second)).toBeNull()
  }
  rpc.mockRejectedValueOnce(new Error('down')); expect(await readReceipt(second)).toBeNull()
  cookie = undefined; expect(await readReceipt(second)).toBeNull()
  for (const query of ['session_id=short', `session_id=${reference}&session_id=${reference}`]) {
    const response = await middleware(req(`${RECEIPT_PATH}?${query}`))
    expect(new URL(response.headers.get('location')!).search).toBe('')
    expect(response.cookies.get(RECEIPT_COOKIE)?.maxAge).toBe(0)
  }
})

it('serves only the exact standalone receipt publicly; sign-in preserves /licenses through password setup', async () => {
  const receipt = await middleware(req(RECEIPT_PATH))
  expect(receipt.headers.get('location')).toBeNull(); expect(getMiddlewareUser).not.toHaveBeenCalled()
  expect(receipt.headers.get('referrer-policy')).toBe('no-referrer')
  expect(receipt.headers.get('cache-control')).toContain('no-store'); expect(receipt.headers.get('x-robots-tag')).toContain('noindex')
  for (const path of ['/licenses', '/licenses/success/extra', '/licenses/successful']) {
    const response = await middleware(req(path))
    expect(new URL(response.headers.get('location')!).searchParams.get('returnTo')).toBe(path)
  }
  for (const path of ['/licenses', RECEIPT_PATH]) { expect(shouldUseLayout(path)).toBe(false); expect(shouldUseWorkspaceProviders(path)).toBe(false) }
  expect(resolveSetPasswordRedirect(new URLSearchParams({ redirect_to: 'https://app.makinari.com/auth/set-password?returnTo=%2Flicenses' }))).toBe('/licenses')
})

it('renders confirmed copy only after a settled receipt; neither page serializes bearer, email or an invitation delivery claim', async () => {
  const receipt = await checkout()
  const page = async () => renderToStaticMarkup(await LicenseReceiptPage({ searchParams: Promise.resolve({ receipt: receipt! }) }))
  rpc.mockResolvedValueOnce({ data: null, error: null })
  const waiting = await page()
  expect(waiting).toContain('Purchase not yet confirmed'); expect(waiting).not.toContain('Purchase confirmed')
  expect(waiting).not.toContain('Activate your license')
  expect(waiting).not.toContain('promotional credits per month')
  expect(waiting).toContain('do not buy again')
  rpc.mockResolvedValueOnce({ data: 'engine_lifetime', error: null })
  const confirmed = await page()
  expect(confirmed).toContain('Purchase confirmed'); expect(confirmed).toContain('Engine Lifetime')
  expect(confirmed).toContain('20 promotional credits per month')
  expect(confirmed).toContain('Choose a site in Licenses')
  expect(confirmed).toContain('first 12 consecutive months from first activation')
  expect(confirmed).toContain('https://www.makinari.com/terms/lifetime-licenses')
  rpc.mockResolvedValueOnce({ data: 'credits_monthly', error: null })
  const monthly = await page()
  expect(monthly).toContain('Credits Monthly')
  expect(monthly).toContain('50 credits per paid month')
  expect(monthly).toContain('Web is the only included agent channel')
  rpc.mockResolvedValueOnce({ data: 'foundry_lifetime', error: null })
  const foundry = await page()
  expect(foundry).toContain('Foundry Lifetime'); expect(foundry).toContain('100 promotional credits per month')
  for (const markup of [waiting, monthly]) expect(markup).not.toContain('Lifetime license agreement')
  for (const markup of [waiting, confirmed, foundry, monthly]) {
    expect(markup).toContain('alt="Makinari"')
    expect(markup).toContain('combination_mark.png')
    expect(markup).toMatch(/aria-label="Receipt actions"[\s\S]*href="\/licenses"/)
    expect(markup).toContain('href="/licenses"'); expect(markup).not.toContain(reference)
    expect(markup).not.toMatch(/invitation (has been|was) sent/i)
  }
})