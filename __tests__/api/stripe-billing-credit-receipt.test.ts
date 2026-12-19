/** @jest-environment node */
import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { GET } from '@/app/api/billing/credit-receipt/route'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { stripReceiptQuery } from '@/lib/licenses/receipt-navigation'
import { CREDIT_RECEIPT_API, CREDIT_RECEIPT_COOKIE } from '@/lib/licenses/receipt-reference'

jest.mock('@/lib/auth/api-site-access', () => ({ requireSiteAccess: jest.fn() }))

const site = randomUUID(), checkout = `cs_test_${randomUUID().replaceAll('-', '')}`
const payment = { site_id: site, transaction_type: 'credits_purchase', transaction_id: `stripe_${checkout}`,
  status: 'completed', payment_method: 'stripe', credits: 52, amount: 0, currency: 'USD', created_at: '2026-10-01T12:00:00Z' }
const db = { from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
  abortSignal: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
beforeEach(() => {
  jest.clearAllMocks()
  db.maybeSingle.mockResolvedValue({ data: payment, error: null })
  jest.mocked(requireSiteAccess).mockResolvedValue({ supabase: db } as never)
})

function request() {
  const redirect = stripReceiptQuery(new NextRequest(`https://example.test/billing/success?credits=515&session_id=${checkout}`))!
  const url = new URL(redirect.headers.get('location')!)
  expect(url.pathname).toBe('/billing/success'); expect(url.search).not.toContain(checkout)
  expect(url.searchParams.has('credits')).toBe(false)
  const cookie = redirect.cookies.get(CREDIT_RECEIPT_COOKIE)!
  expect(cookie).toMatchObject({ httpOnly: true, path: CREDIT_RECEIPT_API, maxAge: 300, secure: true })
  const req = new NextRequest(`https://example.test${CREDIT_RECEIPT_API}?site=${site}&receipt=${url.searchParams.get('receipt')}`)
  req.cookies.set(cookie.name, cookie.value)
  return req
}

it('checks the returned checkout against the exact authorized payment, including a fully discounted package', async () => {
  const req = request(), response = await GET(req)
  expect(requireSiteAccess).toHaveBeenCalledWith(req, site, { requireManager: true })
  expect(db.eq.mock.calls).toEqual([['site_id', site], ['transaction_id', payment.transaction_id]])
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  expect(await response.json()).toEqual({ confirmed: true, credits: 52, amount: 0, date: payment.created_at })
})
it.each([401, 403])('rejects denied access before billing reads (%s)', async status => {
  jest.mocked(requireSiteAccess).mockResolvedValueOnce({ error: NextResponse.json({}, { status }) })
  expect((await GET(request())).status).toBe(status); expect(db.from).not.toHaveBeenCalled()
})
it('rejects missing cookies and mismatched or duplicate tab references', async () => {
  const req = request(); req.cookies.delete(CREDIT_RECEIPT_COOKIE)
  expect(await (await GET(req)).json()).toEqual({ confirmed: false })
  const other = request(); other.nextUrl.searchParams.set('receipt', randomUUID())
  expect(await (await GET(other)).json()).toEqual({ confirmed: false })
  other.nextUrl.searchParams.append('site', site); expect((await GET(other)).status).toBe(400)
  expect(db.from).not.toHaveBeenCalled()
})
it.each([null, { status: 'failed' }, { status: 'pending' }, { site_id: randomUUID() }, { transaction_id: 'unrelated' },
  { transaction_type: 'subscription' }, { credits: 999 }, { currency: 'EUR' }, { amount: -1 }])('withholds unconfirmed records %#', async change => {
  db.maybeSingle.mockResolvedValueOnce({ data: change && { ...payment, ...change }, error: null })
  expect(await (await GET(request())).json()).toEqual({ confirmed: false })
})