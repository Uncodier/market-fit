import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { isTransientAuthLookupError } from '@/lib/supabase/transient-auth-error'
import { licenseRow, managedSite } from './license-model'
import { readLocationRestrictionState } from '@/lib/permissions/location-boundary'
import { readPages } from '@/lib/sites/list-accessible-sites'

export class LicenseAccessError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export async function requireLicenseAccount() {
  // Even if a demo cookie is present, these are real purchases only.
  const db = await createClient(true)
  const { data: { user }, error } = await db.auth.getUser()
  if (isTransientAuthLookupError(error)) throw new LicenseAccessError(503, 'Account verification is temporarily unavailable.')
  if (error || !user) throw new LicenseAccessError(401, 'Sign in to your purchaser account.')
  if (user.is_anonymous) throw new LicenseAccessError(403, 'Guest sessions cannot manage purchased licenses. Sign in to your purchaser account.')
  if (!user.email?.trim() || !user.email_confirmed_at) throw new LicenseAccessError(403, 'Verify your account email before managing licenses.')
  return { db, actorId: user.id as string }
}

type UserDb = Awaited<ReturnType<typeof createClient>>

export async function readMyLicenses(db: UserDb, signal?: AbortSignal) {
  // Auth.uid() identifies claimed purchases; only pending purchases match a verified checkout email.
  const data = await readPages(() => db.rpc('list_my_direct_licenses', {}, { count: 'exact' }), 'id', signal)
  return licenseRow.array().parse(data)
}

export async function readManagedSites(db: UserDb, signal?: AbortSignal) {
  // A personal purchase is still visible without a site. Never return workspace labels across a location boundary.
  const restricted = await readLocationRestrictionState(db)
  if (restricted === null) throw new Error('Site authorization unavailable')
  if (restricted) return []
  const data = await readPages(() => db.rpc('list_my_direct_license_sites', {}, { count: 'exact' }), 'id', signal)
  return managedSite.array().parse(data).sort((a, b) => a.name.localeCompare(b.name))
}

export async function readOwnedLicense(db: UserDb, licenseId: string) {
  const { data, error } = await db.rpc('list_my_direct_licenses').eq('id', licenseId).maybeSingle()
  if (error) throw new Error('License access unavailable')
  return data === null ? null : licenseRow.parse(data)
}