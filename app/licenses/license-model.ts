import { z } from 'zod'

export const licenseNames = {
  engine_lifetime: 'Founder Lifetime (Engine Lifetime)',
  foundry_lifetime: 'Business Lifetime (Foundry Lifetime)',
  credits_monthly: 'Credits Monthly',
} as const

export const licenseSku = z.enum(['engine_lifetime', 'foundry_lifetime', 'credits_monthly'])
export const licenseRow = z.object({
  id: z.string().uuid(), sku: licenseSku,
  status: z.enum(['active', 'expired', 'revoked', 'suspended']),
  site_id: z.string().uuid().nullable(), current_period_end: z.string().datetime({ offset: true }).nullable(),
})
export const managedSite = z.object({ id: z.string().uuid(), name: z.string() })
export const accountInventory = z.object({
  actorId: z.string().uuid(), licenses: licenseRow.array(), sites: managedSite.array(),
})
export type PurchasedLicense = z.infer<typeof licenseRow>
export type ManagedSite = z.infer<typeof managedSite>
export type AccountInventory = z.infer<typeof accountInventory>

export function canRedeemLicense(license: PurchasedLicense) {
  return license.status === 'active' && license.site_id === null
}