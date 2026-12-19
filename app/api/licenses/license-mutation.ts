import { z } from 'zod'
import { readOwnedLicense, requireLicenseAccount } from '@/app/licenses/license-account.server'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { createServiceClient } from '@/lib/supabase/server'
import { redeemDirectPurchaseForSite } from '@/lib/licenses/redeem-site.server'
import { isSameOriginRequest } from '@/lib/http/is-same-origin-request'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { failedLicenseRequest, licenseResponse } from './license-response'

const ids = z.object({ licenseId: z.string().uuid(), siteId: z.string().uuid() }).strict()
const unavailable = () => licenseResponse({ error: 'The license or site is not available to this account.' }, 403)
const changed = () => licenseResponse({ error: 'The license has changed. Refresh before continuing.' }, 409)

export async function changeLicense(request: Request, action: 'redeem' | 'deactivate') {
  try {
    if (!isSameOriginRequest(request)) return unavailable()
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return licenseResponse({ error: 'Expected JSON.' }, 415)
    }
    const { db, actorId } = await requireLicenseAccount()
    let body: unknown
    try { body = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 1024))) }
    catch (error) { return licenseResponse({ error: 'Invalid license request.' }, error instanceof RequestBodyTooLargeError ? 413 : 400) }
    const parsed = ids.safeParse(body)
    if (!parsed.success) return licenseResponse({ error: 'A valid license and site are required.' }, 400)
    const { siteId, licenseId } = parsed.data

    const ownLicense = await readOwnedLicense(db, licenseId)
    if (!ownLicense) return unavailable()
    if (ownLicense.status !== 'active') return changed()
    if (action === 'deactivate' && (ownLicense.sku === 'credits_monthly' || ownLicense.site_id !== siteId)) return changed()
    if (action === 'redeem' && ownLicense.site_id && ownLicense.site_id !== siteId) return changed()

    const access = await requireSiteAccess(request, siteId, { requireManager: true, requireGlobalLocationAccess: true })
    if (access.error) {
      access.error.headers.set('Cache-Control', 'private, no-store')
      return access.error
    }
    if (access.userId !== actorId) return unavailable()

    // The service-only transaction repeats verified purchaser, site, binding and eligibility checks under lock.
    const admin = await createServiceClient(true)
    const { error } = action === 'redeem'
      ? await redeemDirectPurchaseForSite({ db: admin, actorId, licenseId, siteId })
      : await admin.rpc('deactivate_direct_license', { p_actor_id: actorId, p_license_id: licenseId, p_expected_site_id: siteId })
    if (!error) return licenseResponse({ success: true })
    if (error.code === '42501') return unavailable()
    if (error.code === 'P0001' && error.message === 'DIRECT_LICENSE_BILLING_REQUIRED') {
      return licenseResponse({ error: 'Initialize billing for this site before activating a license.' }, 409)
    }
    if (error.code === 'P0001' && ['DIRECT_LICENSE_SITE_CONFLICT', 'DIRECT_LICENSE_CUSTOMER_REVIEW'].includes(error.message)) {
      return licenseResponse({ error: 'This site has existing billing or a checkout that needs review. Choose a different site or contact billing support.' }, 409)
    }
    if (error.code === 'P0001' && ['DIRECT_LICENSE_UNAVAILABLE', 'DIRECT_LICENSE_NONTRANSFERABLE', 'DIRECT_LICENSE_SITE_CHANGED'].includes(error.message)) return changed()
    return failedLicenseRequest(error)
  } catch (error) { return failedLicenseRequest(error) }
}