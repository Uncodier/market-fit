"use client"

import { useLocalization } from '@/app/context/LocalizationContext'
import { AlertCircle } from '../ui/icons'
import { SectionCard, SectionCardFooter, SectionCardHeader } from '../ui/section-card'
import { InvoicePayButton } from './invoice-pay-button'
import { PaymentSummary } from './payment-summary'
import { useBillingPayments } from './use-billing-payments'

export function OutstandingInvoices() {
  const { t } = useLocalization()
  const { payments, siteId, scope, canPayInvoice } = useBillingPayments('outstanding')
  const invoices = payments.filter(canPayInvoice)
  if (!siteId || !invoices.length) return null

  return (
    <SectionCard className="mb-6 border-amber-300/70 dark:border-amber-700/60">
      <SectionCardHeader
        className="bg-amber-50/60 dark:bg-amber-950/20"
        title={<span className="flex items-center gap-2">
          <AlertCircle aria-hidden className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          {t('billing.payment.invoice.catchUp') || 'Bring your account up to date'}
        </span>}
        description={t('billing.payment.invoice.review') || 'Review the outstanding balance and complete payment in Stripe.'}
      />
      <ul>
        {invoices.map(payment => (
          <li key={payment.id}>
            <SectionCardFooter className="flex-col items-stretch gap-4 bg-transparent py-4 sm:flex-row sm:items-center sm:gap-6">
              <PaymentSummary payment={payment} />
              <InvoicePayButton key={scope} siteId={siteId} paymentId={payment.id} />
            </SectionCardFooter>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}