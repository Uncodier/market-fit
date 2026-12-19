import Link from 'next/link'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { Button } from '@/app/components/ui/button'
import { LifetimeCreditTerms, LifetimeTermsLink } from '@/app/licenses/lifetime-license-terms'
import { LicenseCardFooter } from '@/app/licenses/license-card-footer'

export function DirectLicenseBillingNotice({ plan, expired }: { plan: string; expired: boolean }) {
  const monthly = plan === 'credits'
  const name = monthly ? 'Credits Monthly' : plan === 'foundry' ? 'Foundry Lifetime' : 'Engine Lifetime'
  return <SectionCard id="subscription-plan">
    <SectionCardHeader title={name} />
    <SectionCardContent className="space-y-3 text-sm">
      <p>{expired ? 'There is no current paid period for this monthly license. Check your subscription in Licenses.'
        : monthly ? 'This site uses a $10 monthly license with 50 included credits per paid period. Web is the only included agent channel.'
        : 'A lifetime license is active on this site. Its owner can deactivate it in Licenses and activate it on another eligible site.'}</p>
      {!monthly && <LifetimeCreditTerms credits={plan === 'foundry' ? 100 : 20} />}
    </SectionCardContent>
    <LicenseCardFooter label="License management" detail={!monthly && <LifetimeTermsLink />}>
      <Button asChild variant="outline"><Link href="/licenses">Manage purchased licenses</Link></Button>
    </LicenseCardFooter>
  </SectionCard>
}