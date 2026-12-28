import { useLocalization } from '@/app/context/LocalizationContext'
import { Badge } from '../ui/badge'
import type { PaymentTransaction } from './use-billing-payments'

type Translate = (key: string) => string

function paymentLabel(payment: PaymentTransaction, t: Translate) {
  switch (payment.transaction_type) {
    case 'subscription': return t('billing.payment.desc.sub') || 'Subscription Payment'
    case 'credit_purchase':
    case 'credits_purchase': return t('billing.payment.desc.credits') || 'Credit Purchase'
    case 'credit': return t('billing.payment.type.credit') || 'Credit'
    case 'refund': return t('billing.payment.desc.refund') || 'Refund'
    default: return payment.transaction_type || t('billing.payment.desc.trans') || 'Transaction'
  }
}

function paymentStatus(status: string, t: Translate) {
  switch (status) {
    case 'success': return t('billing.payment.status.success') || 'Success'
    case 'completed': return t('billing.payment.status.completed') || 'Completed'
    case 'pending': return t('billing.payment.status.pending') || 'Pending'
    case 'failed': return t('billing.payment.status.failed') || 'Failed'
    case 'refunded': return t('billing.payment.status.refunded') || 'Refunded'
    case 'canceled': return t('billing.payment.status.canceled') || 'Canceled'
    default: return status.charAt(0).toUpperCase() + status.slice(1)
  }
}

function statusColor(status: string) {
  switch (status) {
    case 'success':
    case 'completed': return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300'
    case 'pending': return 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300'
    case 'failed': return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300'
    default: return 'bg-muted text-muted-foreground'
  }
}

export function PaymentSummary({ payment }: { payment: PaymentTransaction }) {
  const { t, locale } = useLocalization()
  const label = paymentLabel(payment, t)
  const description = payment.details?.description
  const currency = payment.currency?.toUpperCase()
  const amount = currency && /^[A-Z]{3}$/.test(currency) && currency !== 'USD'
    ? new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' }).format(payment.amount)
    : `$${payment.amount.toFixed(2)}`

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-1 basis-40 space-y-1">
        <p className="font-medium">
          {label}
          {typeof payment.credits === 'number' && payment.credits > 0 && ` (${payment.credits} ${(t('billing.credits.credits') || 'credits').toLowerCase()})`}
        </p>
        {description && description !== label && <p className="text-muted-foreground">{description}</p>}
        <time className="block text-xs text-muted-foreground" dateTime={payment.created_at}>
          {new Date(payment.created_at).toLocaleDateString(locale || 'en-US', { dateStyle: 'long' })}
        </time>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 sm:flex-col sm:items-end">
        <span className="font-semibold tabular-nums">{amount}</span>
        <Badge className={statusColor(payment.status)}>{paymentStatus(payment.status, t)}</Badge>
      </div>
    </div>
  )
}