import { NextRequest, NextResponse } from 'next/server'
import { BILLING_RECEIPT_PATH, CREDIT_RECEIPT_API, CREDIT_RECEIPT_COOKIE, isReceiptReference, RECEIPT_COOKIE, RECEIPT_PATH } from './receipt-reference'

export function protectReceiptResponse(response: NextResponse) {
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return response
}

// Remove external checkout parameters before rendering any HTML or loading client scripts.
export function stripReceiptQuery(request: NextRequest) {
  const billing = request.nextUrl.pathname === BILLING_RECEIPT_PATH
  if ((!billing && request.nextUrl.pathname !== RECEIPT_PATH) || !request.nextUrl.searchParams.has('session_id')) return null
  const values = request.nextUrl.searchParams.getAll('session_id')
  const token = values.length === 1 && isReceiptReference(values[0]) ? values[0] : ''
  const clean = request.nextUrl.clone()
  clean.search = ''
  // The nonce alone proves nothing. Bind it to the cookie so racing tabs cannot show another checkout's status.
  const nonce = crypto.randomUUID()
  if (token) clean.searchParams.set('receipt', nonce)
  const response = NextResponse.redirect(clean, 303)
  response.cookies.set(billing ? CREDIT_RECEIPT_COOKIE : RECEIPT_COOKIE, token ? `${nonce}.${token}` : '', {
    path: billing ? CREDIT_RECEIPT_API : RECEIPT_PATH, maxAge: token ? 300 : 0, httpOnly: true, secure: clean.protocol === 'https:', sameSite: 'lax',
  })
  return protectReceiptResponse(response)
}