import Link from 'next/link'
import { ArrowRight } from '@/app/components/ui/icons'
import { Button } from '@/app/components/ui/button'
import { CheckoutReceipt } from '@/app/components/billing/checkout-receipt'
import { licenseNames, type PurchasedLicense } from '../license-model'
import { LifetimeTermsLink } from '../lifetime-license-terms'

type Sku = PurchasedLicense['sku']
const credits = { engine_lifetime: 20, foundry_lifetime: 100, credits_monthly: 50 } satisfies Record<Sku, number>
const activationSteps = [
  ['Sign in with your checkout email', 'We linked your license to that address. New to Makinari? Check your inbox for an invitation to create your account.'],
  ['Choose a site in Licenses', 'Select a site you manage or create one, then confirm activation. No license key is needed.'],
] as const

export function PurchaseReceipt({ sku }: { sku: Sku | null }) {
  const lifetime = sku === 'engine_lifetime' || sku === 'foundry_lifetime'
  return <CheckoutReceipt state={sku ? 'confirmed' : 'pending'} status={sku ? 'Purchase confirmed' : 'Awaiting confirmation'}
    title={sku ? licenseNames[sku] : 'Purchase not yet confirmed'}
    subtitle={sku && `${credits[sku]} ${lifetime ? 'promotional credits per month' : 'credits per paid month'}`}
    detail={lifetime && <LifetimeTermsLink />}
    action={<Button asChild data-permission="allow"><Link href="/licenses" prefetch={false}>Open my licenses <ArrowRight size={16} aria-hidden /></Link></Button>}>
    {sku ? <>
      <section aria-labelledby="receipt-next-steps" className="space-y-4">
        <h2 id="receipt-next-steps" className="text-xl font-semibold tracking-tight">Activate your license</h2>
        <ol className="space-y-4">{activationSteps.map(([title, body], i) => <li key={title} className="flex gap-3">
          <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
          <div><p className="font-semibold">{title}</p><p className="text-muted-foreground">{body}</p></div>
        </li>)}</ol>
      </section>
      <p className="border-t border-dashed border-border pt-4 text-xs leading-relaxed text-muted-foreground">{lifetime
        ? 'Credits are included for the first 12 consecutive months from first activation. Unused credits expire monthly. Uncodie Corp may extend the benefit. Access continues for the commercial life of the product.'
        : '$10 per month for one site. Unused plan credits do not roll over. Web is the only included agent channel.'}</p>
    </> : <p>We cannot confirm a license from this link yet. If you just paid, do not buy again. Refresh in a moment or sign in with your checkout email to check Licenses.</p>}
  </CheckoutReceipt>
}