export const RECEIPT_PATH = '/licenses/success'
export const RECEIPT_COOKIE = 'mf_license_receipt'
export const BILLING_RECEIPT_PATH = '/billing/success'
export const CREDIT_RECEIPT_COOKIE = 'mf_credit_receipt'
export const CREDIT_RECEIPT_API = '/api/billing/credit-receipt'

// A Stripe Checkout Session reference is a bearer reference to a receipt, never a license key.
export function isReceiptReference(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && /^cs_(?:live_|test_)?[A-Za-z0-9]{24,}$/.test(value)
}

export function readReceiptReference(nonce: unknown, cookie?: string) {
  if (typeof nonce !== 'string' || !/^[0-9a-f-]{36}$/.test(nonce) || !cookie?.startsWith(`${nonce}.`)) return null
  const value = cookie.slice(37)
  return isReceiptReference(value) ? value : null
}