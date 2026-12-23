'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuthContext } from '@/app/components/auth/auth-context'
import { ArrowRight, KeyRound } from '@/app/components/ui/icons'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { Button } from '@/app/components/ui/button'
import { LifetimeTermsLink } from '@/app/licenses/lifetime-license-terms'
import { LicenseCardFooter } from '@/app/licenses/license-card-footer'
import { canRedeemLicense } from '@/app/licenses/license-model'
import { readLicenseInventory } from '@/app/licenses/read-license-inventory'

/** The account inventory owns verified purchase lookup and site selection.
 * Visiting Billing must never activate a plan or presume a purchase exists. */
export function RedeemPurchasedLicenseCard() {
  const { user, isLoading } = useAuthContext()
  if (isLoading || !user?.email?.trim() || !user.email_confirmed_at || user.is_anonymous) return null
  return <AccountRedemption key={`${user.id}:${user.email}`} actorId={user.id} />
}

function AccountRedemption({ actorId }: { actorId: string }) {
  const [purchase, setPurchase] = useState<'lifetime' | 'monthly' | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    queueMicrotask(async () => {
      if (signal.aborted) return
      try {
        const { licenses } = await readLicenseInventory(actorId, signal)
        const available = licenses.filter(canRedeemLicense)
        if (signal.aborted || !available.length) return
        setPurchase(available.some(license => license.sku !== 'credits_monthly') ? 'lifetime' : 'monthly')
      } catch {
        // A failed lookup is not evidence of a purchase. Billing remains available.
      }
    })
    return () => controller.abort()
  }, [actorId])

  if (!purchase) return null
  return <SectionCard id="redeem-license" className="mb-6">
    <SectionCardHeader title="Redeem a purchased license" description="You have a license ready to activate." actions={
      <span className="inline-flex rounded-lg bg-muted p-2 text-muted-foreground"><KeyRound size={20} aria-hidden /></span>
    } />
    <SectionCardContent className="space-y-4">
      <p className="max-w-prose text-sm leading-relaxed">Choose a purchase and confirm which site you want to activate. You don’t need a code.</p>
    </SectionCardContent>
    <LicenseCardFooter label="Redemption actions" detail={purchase === 'lifetime' && <LifetimeTermsLink />}>
      <Button asChild data-permission="allow"><Link href="/licenses" prefetch={false}>Choose a license <ArrowRight size={16} aria-hidden /></Link></Button>
    </LicenseCardFooter>
  </SectionCard>
}