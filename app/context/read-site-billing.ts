import { ANNUAL_BILLING_FIELDS, BASE_SITE_BILLING_READ_FIELDS, LEGACY_SITE_BILLING_READ_FIELDS, SITE_BILLING_READ_FIELDS, TRIAL_BILLING_FIELDS, PRE_TRIAL_SITE_BILLING_READ_FIELDS } from './site-billing-data'
import { snapshotPostgrestError } from '@/lib/supabase/postgrest-error'
import { isMissingTemporaryWorkspaceLicense } from '@/lib/billing/read-temporary-workspace-license'

/** Read-only rollout compatibility; never hide auth, network, or balance-schema errors. */
export async function readSiteBilling<T>(
  read: (fields: string) => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<{ data: T | null; error: unknown }> {
  let result = await read(SITE_BILLING_READ_FIELDS)
  let fields = SITE_BILLING_READ_FIELDS
  let withDirect = true
  const readFields = (selection: string) => {
    fields = withDirect ? selection : selection.split(', ').filter(field => !['direct_license_id', 'direct_license_period_end'].includes(field)).join(', ')
    return read(fields)
  }
  let withTemporaryLicense = true
  let withTrial = true
  for (let attempt = 0; result.error && attempt < 4; attempt++) {
    if (withTemporaryLicense && isMissingTemporaryWorkspaceLicense(result.error)) {
      withTemporaryLicense = false
      result = await readFields(BASE_SITE_BILLING_READ_FIELDS)
      continue
    }
    const error = snapshotPostgrestError(result.error)
    if (!['42703', 'PGRST204'].includes(error.code)) return result
    const missing = error.message.match(/column\s+(?:billing\.)?["']?(\w+)["']?\s+does not exist/i)?.[1]
      ?? error.message.match(/Could not find the ['"](\w+)['"] column/i)?.[1]
    if (!missing) return result
    if (withDirect && (missing === 'direct_license_id' || missing === 'direct_license_period_end')) {
      withDirect = false
      result = await readFields(fields)
      continue
    }
    if ((ANNUAL_BILLING_FIELDS as readonly string[]).includes(missing)) return readFields(LEGACY_SITE_BILLING_READ_FIELDS)
    if (!(TRIAL_BILLING_FIELDS as readonly string[]).includes(missing) || !withTrial) return result
    // Missing trial schema retains ordinary billing but cannot grant trial permissions.
    result = await readFields(PRE_TRIAL_SITE_BILLING_READ_FIELDS)
    withTrial = withTemporaryLicense = false
  }
  return result
}