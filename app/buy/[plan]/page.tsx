import { notFound } from 'next/navigation'
import { plans } from '@/config/lifetime-launch.json'
import { launchPlan, launchStatus } from '@/lib/licenses/lifetime-launch.server'
import { LifetimeCreditTerms, LifetimeTermsLink } from '@/app/licenses/lifetime-license-terms'
import { LaunchButton } from './launch-button'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Lifetime license | Makinari', referrer: 'no-referrer' } as const

export default async function BuyLicense({ params }: { params: Promise<{ plan: string }> }) {
  const { plan } = await params
  if (!launchPlan(plan)) notFound()
  const status = await launchStatus().catch(() => null)
  const cents = status?.pricesInCents?.[plan]
  return <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6 py-12">
    <header className="space-y-2">
      <p className="font-semibold">Makinari · Lifetime license</p>
      <h1 className="text-4xl font-bold tracking-tight">{plans[plan].name} Lifetime</h1>
      <p className="text-muted-foreground">One site at a time · {plan === 'founder' ? '5 seats · 3 social accounts' : '10 seats · 6 social accounts'}</p>
    </header>
    {status && cents ? <>
      <section className="space-y-3 rounded-xl border p-5">
        <p className="font-medium">{status.name}</p>
        <p><strong className="text-3xl">${cents / 100}</strong> USD · One-time payment</p>
        <progress className="w-full accent-primary" aria-label="Licenses sold" value={status.sold} max={status.total} />
        <p className="text-sm">{status.sold} of 2,000 sold. {status.available ? `${status.available} available at this price.` : 'All remaining spots at this price are on hold. Check again shortly.'}</p>
      </section>
      <LifetimeCreditTerms credits={plan === 'founder' ? 20 : 100} />
      <p className="text-sm">Use your sign-in email at checkout. After payment, activate your license in Licenses. <LifetimeTermsLink /></p>
      <LaunchButton plan={plan} stage={status.stage} />
    </> : <p role="status">{status ? 'All 2,000 licenses have sold.' : 'Checkout is temporarily unavailable. Please try again later.'}</p>}
  </main>
}