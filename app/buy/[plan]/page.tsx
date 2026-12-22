import { notFound } from 'next/navigation'
import { plans } from '@/config/lifetime-launch.json'
import { launchPlan, launchStatus } from '@/lib/licenses/lifetime-launch.server'
import { CheckoutReceipt } from '@/app/components/billing/checkout-receipt'
import { Mail, Sparkles } from '@/app/components/ui/icons'
import { LifetimeTermsLink } from '@/app/licenses/lifetime-license-terms'
import { LifetimeAgreement } from './lifetime-agreement'
import { LaunchButton } from './launch-button'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Lifetime license | Makinari', referrer: 'no-referrer' } as const

export default async function BuyLicense({ params }: { params: Promise<{ plan: string }> }) {
  const { plan } = await params
  if (!launchPlan(plan)) notFound()
  const status = await launchStatus().catch(() => null)
  const cents = status?.pricesInCents?.[plan]
  const { name, credits } = plans[plan]
  return <CheckoutReceipt state="summary" status={status?.name ?? 'Lifetime license'}
    title={`${name} Lifetime`} footerLabel="Checkout actions"
    subtitle={`One site at a time · ${plan === 'founder' ? '5 seats · 3 social accounts' : '10 seats · 6 social accounts'}`}
    action={status && cents ? <LaunchButton key={plan} plan={plan} stage={status.stage}>
      <LifetimeAgreement />
    </LaunchButton> : <LifetimeTermsLink />}>
    {status && cents ? <>
      <section aria-label="Launch price and availability" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-baseline gap-2 font-medium"><strong className="text-4xl font-semibold tracking-tight">${cents / 100}</strong> USD</p>
          <span className="rounded-full bg-[#eaf7df] px-3 py-1 text-xs font-medium text-[#315322] dark:bg-[#cbf7a3]/15 dark:text-[#cbf7a3]">One-time payment</span>
        </div>
        <div className="space-y-2">
          <progress aria-label="Licenses sold" value={status.sold} max={status.total}
            className="block h-1.5 w-full overflow-hidden rounded-full bg-muted accent-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" />
          <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{status.sold.toLocaleString('en-US')} of {status.total.toLocaleString('en-US')} sold</span>
            <span className="font-medium text-foreground">{status.available ? `${status.available} available at this price` : 'All remaining spots are on hold. Check again shortly.'}</span>
          </p>
        </div>
      </section>
      <div className="space-y-4 border-t border-dashed border-border pt-5">
        <section className="flex gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted"><Sparkles size={17} aria-hidden /></span>
          <div className="space-y-1">
            <h2 className="font-semibold">{credits} promotional credits per month</h2>
            <p className="text-muted-foreground">Included for the first 12 consecutive months from first activation. Unused credits expire monthly. Uncodie Corp may extend this benefit.</p>
            <p className="text-muted-foreground">Your plan stays active for the commercial life of Makinari. After the promotion, credits are sold separately.</p>
          </div>
        </section>
        <section className="flex gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted"><Mail size={17} aria-hidden /></span>
          <div className="space-y-1">
            <h2 className="font-semibold">Activate with your checkout email</h2>
            <p className="text-muted-foreground">Use your sign-in email at checkout. After payment, open Licenses and choose a site to activate your plan.</p>
          </div>
        </section>
      </div>
    </> : <p role="status">{status ? 'All 2,000 licenses have sold.' : 'Checkout is temporarily unavailable. Please try again later.'}</p>}
  </CheckoutReceipt>
}