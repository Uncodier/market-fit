type Billing = {
  plan?: string | null
  status?: string | null
  direct_license_id?: string | null
  direct_license_period_end?: string | null
}

/** Read-only mirror of the protected billing projection. The database owns admission. */
export function directBillingPlan(billing?: Billing | null, now = Date.now()) {
  if (billing?.direct_license_id && billing.status !== 'active') return 'commission'
  if (billing?.plan === 'credits') {
    return billing.direct_license_id && now < Date.parse(billing.direct_license_period_end ?? '') ? 'credits' : 'commission'
  }
  return billing?.plan
}

export function connectionAddons(billing?: (Billing & { addons_count?: number | null }) | null, now = Date.now()) {
  if ((billing?.direct_license_id || billing?.plan === 'credits') && directBillingPlan(billing, now) === 'commission') return 0
  return billing?.addons_count || 0
}