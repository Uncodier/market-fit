import Link from 'next/link'
import { ArrowRight, KeyRound } from '@/app/components/ui/icons'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { Button } from '@/app/components/ui/button'
import { LifetimeTermsLink } from '@/app/licenses/lifetime-license-terms'
import { LicenseCardFooter } from '@/app/licenses/license-card-footer'

/** The account inventory owns verified purchase lookup and site selection.
 * Visiting Billing must never activate a plan or presume a purchase exists. */
export function RedeemPurchasedLicenseCard() {
  return <SectionCard id="redeem-license" className="mb-6">
    <SectionCardHeader title="Redeem a purchased license" description="Bought a license on Stripe? You don’t need a code." actions={
      <span className="inline-flex rounded-lg bg-muted p-2 text-muted-foreground"><KeyRound size={20} aria-hidden /></span>
    } />
    <SectionCardContent className="space-y-4">
      <p className="max-w-prose text-sm leading-relaxed">Open your licenses with the verified email you used at checkout. Choose a purchase and confirm which site you want to activate.</p>
    </SectionCardContent>
    <LicenseCardFooter label="Redemption actions" detail={<LifetimeTermsLink />}>
      <Button asChild data-permission="allow"><Link href="/licenses" prefetch={false}>Choose a license <ArrowRight size={16} aria-hidden /></Link></Button>
    </LicenseCardFooter>
  </SectionCard>
}