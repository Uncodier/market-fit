'use client'
import { PayrollPanelSkeleton } from './skeletons'
import { reportCanvas, reportBody } from '@/app/finance/components/report-layout'
import type { ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useSite } from '@/app/context/SiteContext'
import type { Context } from './configuration'
import { getPayrollContext } from './access'

export function usePayrollText() {
  const { t, locale } = useLocalization()
  return {
    p: (key: string, params?: Record<string, string | number>) => t(`workforce.payroll.${key}`, params),
    money: (value: number, currency: string) => new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' }).format(value),
  }
}

export function PayrollWorkspace({ view, children }: {
  view: 'runs' | 'accounting'
  children: (context: Context) => ReactNode
}) {
  const { p } = usePayrollText()
  const { currentSite, requestScope, isLoading, error } = useSite()
  const access = useScreenAccess()
  const context = isLoading || error ? null : getPayrollContext(access, currentSite?.id, requestScope)
  const status = context?.demo ? 'ready' : access.screenScopeStatus
  let panel: ReactNode
  if (error || status === 'unavailable') panel = <p role="alert" className="rounded-lg border border-destructive/30 bg-card p-4">{p('loadError')}</p>
  else if (status === 'denied') panel = <p>{p('denied')}</p>
  else if (isLoading || (!context?.demo && !access.isReady)) panel = <PayrollPanelSkeleton view={view} label={p('checking')}/>
  else if (!context) panel = <p>{p('denied')}</p>
  else if (view === 'runs') return <main className={reportCanvas}>
    <h1 className="sr-only">{p('title')}</h1>
    <div key={`${context.actor}:${context.site}`} className="min-w-0 flex-1">{children(context)}</div>
  </main>
  else panel = <div key={`${context.actor}:${context.site}`} className="grid min-w-0 gap-6">{children(context)}</div>
  return <main className={reportCanvas}>
    <h1 className="sr-only">{p(view === 'runs' ? 'title' : 'accountingTitle')}</h1>
    <div className={reportBody}>{panel}</div>
  </main>
}
