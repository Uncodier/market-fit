import Link from 'next/link'
import type { ReactNode } from 'react'
import { CheckoutReceipt } from '@/app/components/billing/checkout-receipt'
import { ArrowRight } from '@/app/components/ui/icons'
import { Button } from '@/app/components/ui/button'
import { formatPrice, parseBillingInterval, subscriptionPrice } from '@/lib/billing-pricing'
import type { Site } from '@/app/context/site-types'

type Translate = (key: string, params?: Record<string, string | number>) => string
export type CreditPayment = { confirmed: true; credits: number; date: string; amount: number }
type Props = {
  plan: string | null
  payment: CreditPayment | null
  site: Pick<Site, 'name' | 'billing' | 'billing_read_status'> | null
  refreshed: boolean
  t: Translate
  locale: string
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words text-right font-medium tabular-nums [overflow-wrap:anywhere]">{children}</dd>
  </div>
}

export function BillingReceipt({ plan, payment, site, refreshed, t, locale }: Props) {
  const plans = {
    commission: { name: t('billing.success.freePlan') || 'Free Plan', monthlyPrice: 0 },
    engine: { name: t('billing.plan.engine.title') || 'Engine', monthlyPrice: 23 },
    foundry: { name: t('billing.plan.foundry.title') || 'Foundry', monthlyPrice: 99 },
    enterprise: { name: t('billing.plan.enterprise.title') || 'Reactor', monthlyPrice: 500 },
  }
  const selected = plan && Object.hasOwn(plans, plan) ? plans[plan as keyof typeof plans] : null
  const billing = refreshed && site?.billing_read_status !== 'unavailable' ? site?.billing : undefined
  const interval = parseBillingInterval(billing?.billing_interval) ?? 'month'
  const extras = billing?.addons_count ?? 0
  const addonOnly = plan === 'commission'
  const paidPlan = !!billing?.paid_subscription_invoice_id && billing.paid_subscription_plan === plan &&
    billing.paid_subscription_addons_count === extras
  // A return URL identifies the view, not an invoice. Show stored plan pricing
  // separately from the amount actually paid for a specific credit purchase.
  const matches = selected && billing && billing.plan === plan && !billing.direct_license_id &&
    billing.plan_credit_source !== 'direct_license' && (!billing.status || billing.status === 'active') &&
    (!billing.subscription_status || billing.subscription_status === 'active') &&
    (!addonOnly || (paidPlan && Number.isSafeInteger(extras) && extras > 0))
  const price = matches ? subscriptionPrice(addonOnly ? extras * 10 : selected.monthlyPrice, interval) : null
  const intervalLabel = interval === 'year' ? t('billing.interval.year') || 'year' : t('billing.interval.month') || 'month'
  const planTitle = selected && (addonOnly ? selected.name : t('billing.success.planName', { plan: selected.name }) || `${selected.name} Plan`)
  const pending = t('billing.success.awaitingConfirmation') || 'Awaiting billing confirmation'
  const status = payment ? t('billing.success.paymentTitle') || 'Payment Successful!'
    : !price ? pending : addonOnly ? selected?.name || 'Free Plan' : t('billing.plan.current') || 'Current Plan'
  const title = payment ? `+${payment.credits} ${t('billing.checkout.credits') || 'Credits'}`
    : addonOnly && price ? t('billing.addons.title') || 'Connected Accounts & Add-ons'
    : planTitle || (plan === null ? t('billing.payment.type.credits') || 'Credit Purchase' : t('billing.plan.title') || 'Subscription Plan')
  const timestamp = payment?.date ?? (price && paidPlan ? billing?.paid_subscription_paid_at : null)
  const date = timestamp && Number.isFinite(Date.parse(timestamp)) ? new Intl.DateTimeFormat(locale || 'en', {
    year: 'numeric', month: 'long', day: 'numeric',
  }).format(new Date(timestamp)) : null
  return <CheckoutReceipt state={payment || (price && paidPlan) ? 'confirmed' : price ? 'summary' : 'pending'}
    status={status} title={title} subtitle={payment ? t('billing.success.creditsDescription') || 'Your credits have been added to your account'
      : price ? `${formatPrice(price.total)}/${intervalLabel}` : null}
    detail={<Link className="font-medium underline underline-offset-4" href="/billing?tab=payment_history">{t('billing.success.viewHistory') || 'View payment history'}</Link>}
    action={<Button asChild data-permission="allow" className="whitespace-normal text-center"><Link href="/dashboard">{t('billing.success.continue') || 'Continue to Dashboard'} <ArrowRight size={16} aria-hidden /></Link></Button>}>
    <dl className="divide-y divide-border/70">
      {site?.name && <Detail label={t('billing.success.workspace') || 'Workspace'}>{site.name}</Detail>}
      {date && <Detail label={t('billing.payment.table.date') || 'Date'}>{date}</Detail>}
      {payment && <Detail label={t('billing.payment.table.amount') || 'Amount'}>{formatPrice(payment.amount)}</Detail>}
      {payment && billing && typeof billing.credits_available === 'number' && Number.isFinite(billing.credits_available) &&
        <Detail label={t('billing.success.newBalance') || 'New Balance'}>{billing.credits_available}</Detail>}
      {price && paidPlan && !addonOnly && billing?.plan_credit_allowance != null && billing.plan_credit_allowance > 0 &&
        <Detail label={t('billing.checkout.credits') || 'Credits'}>{billing.plan_credit_allowance}/{t('billing.interval.month') || 'month'}</Detail>}
      {price && interval === 'year' && <Detail label={t('billing.plan.annual') || 'Annual'}>
        {t('billing.success.annualEquivalent', { price: formatPrice(price.monthlyEquivalent) }) || `${formatPrice(price.monthlyEquivalent)}/month equivalent · billed annually`}
      </Detail>}
    </dl>
    {!payment && <p className="border-t border-dashed border-border pt-4 text-sm leading-relaxed text-muted-foreground">
      {price ? addonOnly ? t('billing.success.freeAddons', { count: extras }) || `Current add-ons: ${extras}. Your base plan remains free.`
        : t('billing.success.monthlyCredits') || 'Credits remain monthly. Add-ons billed separately.'
        : t('billing.receipt.pending') || 'We cannot confirm this payment yet. Check payment history before trying again.'}
    </p>}
  </CheckoutReceipt>
}