import { z } from 'zod'
import { requireLicenseAccount } from '@/app/licenses/license-account.server'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { failedLicenseRequest, licenseResponse } from '../license-response'
import { stopPurchaserRenewal } from './stop-renewal.server'

const requestBody = z.object({ licenseId: z.string().uuid() }).strict()

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request)) return licenseResponse({ error: 'A same-origin request is required.' }, 403)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return licenseResponse({ error: 'Expected JSON.' }, 415)
    }
    const account = await requireLicenseAccount()
    if (new URL(request.url).search) return licenseResponse({ error: 'Unexpected query parameters.' }, 400)

    let body: unknown
    try { body = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 1024))) }
    catch (error) { return licenseResponse({ error: 'Invalid cancellation request.' }, error instanceof RequestBodyTooLargeError ? 413 : 400) }
    const parsed = requestBody.safeParse(body)
    if (!parsed.success) return licenseResponse({ error: 'A valid license ID is required.' }, 400)

    await stopPurchaserRenewal(account, parsed.data.licenseId)
    return licenseResponse({ success: true })
  } catch (error) { return failedLicenseRequest(error) }
}