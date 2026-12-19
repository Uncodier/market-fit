import { NextResponse } from 'next/server'
import { LicenseAccessError } from '@/app/licenses/license-account.server'

export function licenseResponse(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export function failedLicenseRequest(error: unknown) {
  return error instanceof LicenseAccessError ? licenseResponse({ error: error.message }, error.status)
    : licenseResponse({ error: 'Licenses are temporarily unavailable. Refresh to check the current state.' }, 503)
}