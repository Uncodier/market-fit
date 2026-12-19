import { snapshotPostgrestError } from '@/lib/supabase/postgrest-error'
import type { Site } from '@/app/context/site-types'

type StoredSocialAccount = NonNullable<NonNullable<Site['settings']>['social_media']>[number] & Record<string, unknown>
type SocialBillingSettings = Pick<NonNullable<Site['settings']>, 'id' | 'channels'> & {
  social_media?: StoredSocialAccount[] | null
  updated_at?: string | null
}
type SocialBillingFields = Pick<NonNullable<Site['billing']>, 'plan' | 'auto_renew' | 'addons_count' |
  'trial_started_at' | 'trial_ends_at' | 'trial_converted_at' | 'temporary_workspace_license' |
  'subscription_status' | 'status' | 'paid_subscription_period_start' | 'paid_subscription_period_end' | 'direct_license_id' | 'direct_license_period_end'>

export type SocialBillingSiteRow = {
  settings: SocialBillingSettings | SocialBillingSettings[] | null
  billing: SocialBillingFields | SocialBillingFields[] | null
}

export function isMissingTemporaryWorkspaceLicense(error: unknown): boolean {
  const { code, message } = snapshotPostgrestError(error)
  return (code === '42703' && /\bcolumn\s+(?:[\w".]+\.)?"?temporary_workspace_license"?\s+does not exist/i.test(message)) ||
    (code === 'PGRST204' && /Could not find the 'temporary_workspace_license' column/i.test(message))
}

export async function readWithTemporaryWorkspaceLicense<T>(
  read: (fields: string) => PromiseLike<{ data: T | null; error: unknown }>,
) {
  const base = 'plan,status,auto_renew,addons_count,trial_started_at,trial_ends_at,trial_converted_at,subscription_status,paid_subscription_period_start,paid_subscription_period_end'
  let direct = true
  let temporary = true
  const run = () => read(base + (direct ? ',direct_license_id,direct_license_period_end' : '') + (temporary ? ',temporary_workspace_license' : ''))
  let result = await run()
  for (let i = 0; result.error && i < 2; i++) {
    const { code, message } = snapshotPostgrestError(result.error)
    if (temporary && isMissingTemporaryWorkspaceLicense(result.error)) temporary = false
    else if (direct && ((code === '42703' && /\bcolumn\s+(?:[\w".]+\.)?"?direct_license_(id|period_end)"?\s+does not exist/i.test(message)) ||
      (code === 'PGRST204' && /Could not find the 'direct_license_(id|period_end)' column/i.test(message)))) direct = false
    else break
    result = await run()
  }
  return result
}