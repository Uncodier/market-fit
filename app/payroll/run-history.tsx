'use client'

import { useState } from 'react'
import { format } from 'date-fns'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { CalendarIcon } from '@/app/components/ui/icons'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { ToolbarDateRangePicker } from '@/app/components/ui/toolbar-date-range-picker'
import { StatusDot } from '@/app/components/documents/document-list'
import { useLocalization } from '@/app/context/LocalizationContext'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { runHistoryFilter, type RunHistoryRow } from '@/lib/payroll/contracts'
import { listPayrollRuns } from './actions'
import type { Context } from './configuration'
import { demoPayrollRun } from './demo-runs'
import type { RunPeriod } from './run-detail'
import { PayrollRowsSkeleton } from './skeletons'
import { usePayrollText } from './workspace'

const pageSize = 25
type Period = { start: Date; end: Date }
const amountColumns = ['gross', 'net', 'withholding', 'contribution'] as const

export function useRunHistory(context: Context, active: boolean) {
  const [filter, setFilter] = useState<(typeof runHistoryFilter.options)[number]>('all')
  const [offset, setOffset] = useState(0)
  const [period, setPeriod] = useState<Period | null>(null)
  const range = period && { from: format(period.start, 'yyyy-MM-dd'), to: format(period.end, 'yyyy-MM-dd') }
  const { demo, actor, site } = context
  const query = useSWR(demo || !active ? null : ['payroll-run-history', actor, site, filter, offset, range],
    () => range ? listPayrollRuns(context, filter, offset, range) : listPayrollRuns(context, filter, offset), { keepPreviousData: false })
  const rows = demo && active ? [demo.draftStart, demo.closedStart].flatMap((period): RunHistoryRow[] => {
    const run = demoPayrollRun(demo, period)
    if (!run || (filter !== 'all' && run.state !== filter)) return []
    const { periodEnd, payDate, currency, employees, gross, net, withholding, contribution } = run.snapshot
    if (range && (period > range.to || periodEnd < range.from)) return []
    return [{ period, periodEnd, payDate, currency, state: run.state, employeeCount: employees.length, gross, net, withholding, contribution }]
  }) : query.data

  return { filter, offset, setOffset, rows, period, error: query.error, refresh: query.mutate,
    selectPeriod(value: Period | null) { setPeriod(value); setOffset(0) },
    selectFilter(value: string) { setFilter(runHistoryFilter.parse(value)); setOffset(0) } }
}

export function PayrollHistoryFilters({ history }: { history: ReturnType<typeof useRunHistory> }) {
  const { p } = usePayrollText()
  const { filter, selectFilter, period, selectPeriod } = history
  return <>
    <Tabs value={filter} onValueChange={selectFilter} className="min-w-0 max-w-full">
      <TabsList aria-label={p('status')} className="h-9 max-w-full justify-start overflow-x-auto bg-muted/50">
        <TabsTrigger value="all" aria-controls="payroll-history-results">{p('allStates')}</TabsTrigger>
        <TabsTrigger value="draft" aria-controls="payroll-history-results">{p('draft')}</TabsTrigger>
        <TabsTrigger value="closed" aria-controls="payroll-history-results">{p('closed')}</TabsTrigger>
      </TabsList>
    </Tabs>
    <ToolbarDateRangePicker initialStartDate={period?.start} initialEndDate={period?.end}
      onRangeChange={(start,end) => selectPeriod({start,end})}
      clearLabel={p('clearPeriod')} onClear={period ? () => selectPeriod(null) : undefined}/>
  </>
}

export function PayrollRunHistory({ history, busy, open }: {
  history: ReturnType<typeof useRunHistory>; busy: boolean; open: (period: RunPeriod) => void
}) {
  const { p, money } = usePayrollText()
  const { t } = useLocalization()
  const { offset, setOffset, rows, error, period, filter, refresh } = history
  const hasMore = (rows?.length ?? 0) > pageSize && offset < 1000000
  const filtered = !!period || filter !== 'all'
  return <FinanceStatementCard title={p('runHistory')} contentClassName="px-4 sm:px-6">
        {error ? <div role="alert" className="flex flex-wrap items-center gap-3 py-4 text-sm">
          <p>{p('historyError')}</p><Button size="sm" variant="outline" onClick={() => void refresh().catch(() => undefined)}>{t('common.retry')}</Button>
        </div> : !rows ? <PayrollRowsSkeleton label={p('loading')}/> :
          rows.length === 0 ? offset > 0 ? <p role="status" className="py-4 text-sm text-muted-foreground">{p('noOlderRuns')}</p> :
            <EmptyCard icon={<CalendarIcon />} title={p(filtered ? period ? 'noRunsForPeriod' : 'noRunsForState' : 'noRuns')}
              description={p(filtered ? 'noMatchingRunsHint' : 'noRunsHint')} showShadow={false} contentClassName="min-h-48 py-6" /> :
            <Table aria-label={p('runHistory')} className="table-auto whitespace-nowrap">
              <TableHeader><TableRow>
                {['historyPeriod', 'payDate', 'status'].map(key => <TableHead key={key} scope="col">{p(key)}</TableHead>)}
                {['historyEmployees', ...amountColumns].map(key => <TableHead key={key} scope="col" className="text-right">{p(key)}</TableHead>)}
              </TableRow></TableHeader>
              <TableBody>{rows.slice(0, pageSize).map(row => <TableRow key={`${row.period}:${row.scheduleKey ?? ''}`}>
                <TableCell><Button type="button" variant="link" className="h-auto p-0" disabled={busy}
                  onClick={() => open({ start: row.period, end: row.periodEnd, scheduleKey: row.scheduleKey })}>
                  {row.period} – {row.periodEnd}{row.frequency && ` · ${p(`frequency.${row.frequency}`)}`}
                </Button></TableCell>
                <TableCell>{row.payDate}</TableCell>
                <TableCell><StatusDot status={row.state} label={p(row.state)}/></TableCell>
                <TableCell className="text-right tabular-nums">{row.employeeCount}</TableCell>
                {amountColumns.map(key => <TableCell key={key} className="text-right tabular-nums">{money(row[key], row.currency)}</TableCell>)}
              </TableRow>)}</TableBody>
            </Table>}
        {(offset > 0 || hasMore) && <div className="flex flex-wrap gap-2 border-t py-3">
          <Button type="button" size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(offset - pageSize)}>{p('newer')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={!hasMore} onClick={() => setOffset(offset + pageSize)}>{p('older')}</Button>
        </div>}
  </FinanceStatementCard>
}