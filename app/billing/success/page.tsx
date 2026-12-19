"use client"

import { Suspense, useEffect, useEffectEvent, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useSite } from '@/app/context/SiteContext'
import { useLocalization } from '@/app/context/LocalizationContext'
import { LoadingSkeleton } from '@/app/components/ui/loading-skeleton'
import { CREDIT_RECEIPT_API } from '@/lib/licenses/receipt-reference'
import { fetchRead } from '@/lib/http/fetch-read'
import { BillingReceipt, type CreditPayment } from './billing-receipt'

async function readCreditPayment(site: string, receipt: string, signal: AbortSignal): Promise<CreditPayment | null> {
  const response = await fetchRead(`${CREDIT_RECEIPT_API}?${new URLSearchParams({ site, receipt })}`, {
    credentials: 'same-origin', cache: 'no-store', signal,
  }, 8000)
  if (!response.ok) return null
  const data = await response.json()
  if (data?.confirmed !== true || !Number.isSafeInteger(data.credits) || data.credits <= 0 ||
    !Number.isFinite(data.amount) || data.amount < 0 || typeof data.date !== 'string' || !Number.isFinite(Date.parse(data.date))) return null
  return data
}

function ReceiptReturn({ plan, receipt }: { plan: string | null; receipt: string | null }) {
  const { currentSite, refreshSites, refreshSiteBilling } = useSite()
  const { t, locale } = useLocalization()
  const [result, setResult] = useState<{ refreshed: boolean; payment: CreditPayment | null }>()
  const siteId = currentSite?.id
  const refresh = useEffectEvent(async () => {
    if (siteId && refreshSiteBilling) await refreshSiteBilling(siteId)
    else await refreshSites()
  })

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      let payment: CreditPayment | null = null
      let refreshed = false
      try {
        if (receipt && siteId && !siteId.startsWith('demo-')) {
          payment = await readCreditPayment(siteId, receipt, controller.signal)
        }
        if (controller.signal.aborted) return
        await refresh()
        refreshed = true
      } catch { /* Never substitute checkout query parameters for missing payment or balance data. */ }
      if (!controller.signal.aborted) setResult({ refreshed, payment })
    }
    void load()
    return () => controller.abort()
  }, [siteId, receipt])

  if (!result) return <Loading />
  return <BillingReceipt plan={plan} site={currentSite} payment={result.payment} refreshed={result.refreshed} t={t} locale={locale} />
}

function SuccessContent() {
  const { currentSite, requestScope, isLoading } = useSite()
  const params = useSearchParams()
  if (isLoading && !currentSite) return <Loading />
  const receipt = params.getAll('receipt').length === 1 ? params.get('receipt') : null
  const plan = !params.has('receipt') && !params.has('credits') && params.getAll('plan').length === 1 ? params.get('plan') : null
  // Retire local receipt state, including any in-flight read, when account or workspace changes.
  return <ReceiptReturn key={JSON.stringify([requestScope?.actorId, currentSite?.id, receipt, plan])} plan={plan} receipt={receipt} />
}

function Loading() {
  const { t } = useLocalization()
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-2">
    <LoadingSkeleton variant="fullscreen" size="md" />
    <p role="status" className="text-muted-foreground">{t('billing.success.loading') || 'Loading...'}</p>
  </main>
}

export default function BillingSuccessPage() {
  return <Suspense fallback={<Loading />}><SuccessContent /></Suspense>
}