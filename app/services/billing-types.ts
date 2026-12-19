import type { BillingCreditBalances } from "@/lib/types/billing-credits.types"
import type { BillingInterval } from "@/lib/billing-pricing"
import type { TemporaryWorkspaceLicense } from "@/lib/billing/startup-trial"
import type { EntitlementPlan } from '@/lib/license-entitlements'

export interface BillingData extends BillingCreditBalances {
  status?: string | null
  plan: EntitlementPlan
  temporary_workspace_license?: TemporaryWorkspaceLicense | null
  billing_interval?: BillingInterval
  subscription_status?: string | null
  addons_count?: number
  card_name?: string
  card_number?: string
  card_expiry?: string
  card_cvc?: string
  card_address?: string
  card_city?: string
  card_postal_code?: string
  card_country?: string
  tax_id?: string
  billing_address?: string
  billing_city?: string
  billing_postal_code?: string
  billing_country?: string
  auto_renew?: boolean
  credits_available?: number
  credits_used?: number
  account_balance?: number
}
