"use client"

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { format, parse, subMonths } from 'date-fns'
import { useSite } from '@/app/context/SiteContext'
import { useLocalization } from '@/app/context/LocalizationContext'
import { toast } from 'sonner'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/app/components/ui/tabs'
import { Button } from '@/app/components/ui/button'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { FinanceSkeleton } from './finance-skeleton'
import { reportCanvas, reportBody } from './report-layout'
import { SyncJournalEntriesDialog } from '@/app/accounting/components/SyncJournalEntriesDialog'
import { CalendarDateRangePicker } from '@/app/components/ui/date-range-picker'
import { ListToolbar } from '@/app/components/ui/list-toolbar'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { TrendingUp, Building, ListOrdered, Download, RotateCw } from '@/app/components/ui/icons'
import { reportCurrency } from '../report-currency'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { downloadFinanceReport, financeReportCsv } from '../report-export'
import type { FinanceReportTab } from '../report-types'
import { FinanceReportContent } from './FinanceReportContent'
import { FinanceReportFiltersDialog } from './FinanceReportFiltersDialog'
import { useFinanceReport } from './useFinanceReport'
import { emptyFinanceReportFilters, filterReportAmounts, type FinanceReportFilters } from '../report-filters'

export function FinanceReportsClient() {
  const { currentSite } = useSite()
  // Remount site-scoped filters and outstanding request generations together.
  return <SiteFinanceReports key={currentSite?.id ?? 'no-site'} siteId={currentSite?.id}
    defaultCurrency={getWorkforceDemo(currentSite?.id)?.currency ?? currentSite?.settings?.currency} />
}

function SiteFinanceReports({ siteId, defaultCurrency }: { siteId?: string; defaultCurrency?: string }) {
  const { t } = useLocalization()
  const currency = reportCurrency(defaultCurrency) ?? ''
  const [from, setFrom] = useState(() => format(subMonths(
    parse(new Date().toISOString().slice(0, 10), 'yyyy-MM-dd', new Date()), 1,
  ), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [tab, setTab] = useState<FinanceReportTab>('pnl')
  const [filtersByTab, setFiltersByTab] = useState<Partial<Record<FinanceReportTab, FinanceReportFilters>>>({})
  const filters = filtersByTab[tab] ?? emptyFinanceReportFilters
  const filtered = filters.codes.length > 0 || filters.types.length > 0
  const source = useSearchParams().get('source') === 'payroll' ? 'payroll' : undefined
  function applyFilters(next: FinanceReportFilters) {
    setFiltersByTab(previous => ({ ...previous, [tab]: next }))
    if (source) {
      const url = new URL(window.location.href)
      url.searchParams.delete('source')
      window.history.pushState(null, '', url)
    }
  }
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false)
  const report = useFinanceReport({ siteId, currency, tab, from, to, asOf: to, source })
  const data = useMemo(() => report.data && ({
    ...report.data, amounts: filterReportAmounts(report.data.amounts, report.data.accounts, filters),
  }), [report.data, filters])

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('breadcrumb:update', {
      detail: { title: t('layout.sidebar.financeReports') || 'Finance Reports' },
    }))
  }, [t])

  useEffect(() => {
    const openSync = () => setIsSyncModalOpen(true)
    window.addEventListener('finance:loadReport', openSync)
    return () => window.removeEventListener('finance:loadReport', openSync)
  }, [])

  const exportReport = useCallback(() => {
    if (!data) return toast.error('Load a complete report before exporting')
    try {
      const csv = financeReportCsv({ tab, currency, source, filtered, ...data })
      const prefix = `${source ? 'payroll_' : ''}${filtered ? 'filtered_' : ''}`
      downloadFinanceReport(csv, `${prefix}${tab}_${currency}_${tab === 'pnl' ? `${from}_${to}` : to}.csv`)
    } catch {
      toast.error('Could not export the report. Please try again.')
    }
  }, [data, tab, currency, from, to, source, filtered])

  useEffect(() => {
    window.addEventListener('finance:exportReport', exportReport)
    return () => window.removeEventListener('finance:exportReport', exportReport)
  }, [exportReport])

  return (
    <Tabs value={tab} onValueChange={value => setTab(value as FinanceReportTab)}
      className={reportCanvas}>
      <StickyHeader>
        <ListToolbar tabs={
            <TabsList className="h-9 p-1 bg-muted/50 rounded-lg flex w-full sm:w-auto">
              <TabsTrigger value="pnl" className="text-xs gap-1.5" title={t('accounting.pnl') || 'Profit & Loss'}>
                <TrendingUp className="w-3.5 h-3.5" />{t('accounting.pnl') || 'Profit & Loss'}
              </TabsTrigger>
              <TabsTrigger value="bs" className="text-xs gap-1.5" title={t('accounting.bs') || 'Balance Sheet'}>
                <Building className="w-3.5 h-3.5" />{t('accounting.bs') || 'Balance Sheet'}
              </TabsTrigger>
              <TabsTrigger value="tb" className="text-xs gap-1.5" title={t('accounting.tb') || 'Trial Balance'}>
                <ListOrdered className="w-3.5 h-3.5" />{t('accounting.tb') || 'Trial Balance'}
              </TabsTrigger>
            </TabsList>
        } actions={<>
            <ToolbarIconButton label="Refresh" onClick={report.refresh} disabled={!siteId || !currency}>
              <RotateCw className="h-4 w-4" aria-hidden />
            </ToolbarIconButton>
            <ToolbarIconButton label="Export report" onClick={exportReport} disabled={!data}>
              <Download className="h-4 w-4" aria-hidden />
            </ToolbarIconButton>
        </>} controls={<>
            <FinanceReportFiltersDialog key={tab} tab={tab} accounts={report.data?.accounts}
              filters={filters} legacyScope={!!source} onApply={applyFilters} />
            <CalendarDateRangePicker
              iconOnly
              onRangeChange={(start, end) => { setFrom(format(start, 'yyyy-MM-dd')); setTo(format(end, 'yyyy-MM-dd')) }}
              initialStartDate={parse(from, 'yyyy-MM-dd', new Date())}
              initialEndDate={parse(to, 'yyyy-MM-dd', new Date())} />
        </>} />
      </StickyHeader>
      <TabsContent value={tab} className={`${reportBody} mt-0 flex-1 overflow-auto`}>
        <p className="text-sm text-muted-foreground">
          {currency ? `${currency} entries only. No currency conversion. ` : ''}
          Accounting dates use UTC; the end date includes the entire UTC day.
        </p>
        {source && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <p>{t(`finance.payroll.scope.${tab}`)}</p>
          <NavigationLink href="/accounting/entries?source=payroll" className="underline underline-offset-4">{t('finance.payroll.entries')}</NavigationLink>
        </div>}
        {filtered && <p className="text-sm text-muted-foreground" role="status">{t('finance.filters.partial')}</p>}
        {!siteId ? <p>Select a site to view finance reports.</p>
          : !currency ? <p>Configure a valid currency in Company Settings to load this report.</p>
          : report.error ? (
            <div role="alert" className="rounded-lg border border-destructive/30 p-6 space-y-3">
              <h2 className="font-semibold">Finance report unavailable</h2>
              <p>{report.errorMessage}</p>
              <Button variant="outline" onClick={report.refresh}>Try again</Button>
            </div>
          ) : report.loading ? (
            <FinanceSkeleton />
          ) : data ? <FinanceReportContent {...data} tab={tab} currency={currency} from={from} to={to} asOf={to} filtered={filtered} /> : null}
      </TabsContent>
      {siteId && <SyncJournalEntriesDialog open={isSyncModalOpen} onOpenChange={setIsSyncModalOpen} onSynced={report.refresh} />}
    </Tabs>
  )
}