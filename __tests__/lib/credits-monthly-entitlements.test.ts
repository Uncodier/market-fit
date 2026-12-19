import { effectiveBillingPlan } from '@/lib/billing/startup-trial'
import { canConnectAgentChannel, canConnectSocialAccount } from '@/lib/billing-limits'
import { licensePlanLabel, requiredMemberPlan } from '@/lib/license-entitlements'
import { memberLicenseSchema } from '@/lib/licenses/member-license-schema'
import { hydrateSiteBilling } from '@/app/context/site-billing-data'
import { normalizeBillingPlan } from '@/lib/billing-plans'

const billing = hydrateSiteBilling({ plan:'credits', status:'active', direct_license_id:'00000000-0000-4000-8000-000000000001',
  direct_license_period_end:'2100-03-01T00:00:00Z', addons_count:0 })
const end = Date.parse(billing.direct_license_period_end!)

it('recognizes the direct entitlement, but never as ordinary Stripe metadata or an upgrade target', () => {
  expect(effectiveBillingPlan(billing,end-1)).toBe('credits')
  expect(licensePlanLabel('credits')).toBe('Credits Monthly')
  expect(normalizeBillingPlan('credits')).toBeNull()
  expect(requiredMemberPlan(5)).toBe('engine')
  expect(memberLicenseSchema.safeParse({ siteId:billing.direct_license_id,plan:'credits',current:5,limit:5,requiredPlan:'foundry' }).success).toBe(true)
})

it('keeps web out of the shared custom-connection pool and stops accepting stale coverage', () => {
  expect(canConnectSocialAccount({billing},3)).toBe(true)
  expect(canConnectSocialAccount({billing},4)).toBe(false)
  expect(canConnectAgentChannel({billing})).toBe(false)
  expect(canConnectAgentChannel({billing:{...billing,addons_count:1}})).toBe(true)
  expect(effectiveBillingPlan(billing,end)).toBe('commission')
  expect(effectiveBillingPlan({...billing,direct_license_id:null},end-1)).toBe('commission')
  expect(effectiveBillingPlan({...billing,status:'inactive'},end-1)).toBe('commission')
  expect(canConnectAgentChannel({billing:{...billing,direct_license_period_end:null,addons_count:10}})).toBe(false)
})