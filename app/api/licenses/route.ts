import { readManagedSites, readMyLicenses, requireLicenseAccount } from '@/app/licenses/license-account.server'
import { failedLicenseRequest, licenseResponse } from './license-response'

export async function GET(request: Request) {
  try {
    const { db, actorId } = await requireLicenseAccount()
    if (new URL(request.url).search) return licenseResponse({ error: 'This list does not accept filters.' }, 400)
    const [licenses, sites] = await Promise.all([readMyLicenses(db, request.signal), readManagedSites(db, request.signal)])
    return licenseResponse({ actorId, licenses, sites })
  } catch (error) { return failedLicenseRequest(error) }
}