'use client'

import { emptyFromCount } from '@/lib/navigation/list-state'
import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { PeriodPicker } from './period-picker'
import { ListToolbar } from '@/app/components/ui/list-toolbar'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { TopBarListState, TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { reportBody } from '@/app/finance/components/report-layout'
import { PayrollActionDialog } from './action-dialog'
import { getPayrollPeriodContext, recordPayment, reviewPayrollPeriod } from './actions'
import { Field, type Context } from './configuration'
import { RunDetail, type Run } from './run-detail'
import { PayrollHistoryFilters, PayrollRunHistory, useRunHistory } from './run-history'
import { demoPayrollRun } from './demo-runs'
import { RunDetailSkeleton } from './skeletons'
import { usePayrollText } from './workspace'

export function Runs({ context }: { context: Context }) {
  const { p, money } = usePayrollText()
  const { t } = useLocalization()
  const demo = context.demo
  const { mutate } = useSWRConfig()
  const bounds = useSWR(demo ? null : ['payroll-period-context', context.actor, context.site], () => getPayrollPeriodContext(context))
  const waitingStart = bounds.data?.nextStart && bounds.data.nextStart > bounds.data.latestEnd ? bounds.data.nextStart : null
  const [result, setResult] = useState<Run | null>(() => demo ? demoPayrollRun(demo, demo.draftStart) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [tab, setTab] = useState('current')
  const history = useRunHistory(context, tab === 'history')

  function invalidateHistory() {
    return mutate(key => Array.isArray(key) && key[0] === 'payroll-run-history' && key[1] === context.actor && key[2] === context.site, undefined)
  }

  async function openPeriod(start: string, end: string) {
    setTab('current')
    if (demo) { setResult(demoPayrollRun(demo, start)); return }
    setBusy(true); setResult(null); setError(false)
    try {
      const reviewed = await reviewPayrollPeriod(context, start, end, null)
      setResult(reviewed)
      if (reviewed.state === 'draft') await invalidateHistory()
    }
    catch (err) { void bounds.mutate().catch(() => undefined); throw err }
    finally { setBusy(false) }
  }

  async function close() {
    if (demo || !result || result.state !== 'draft' || result.snapshot.blocked) throw new Error('Not eligible')
    try { setResult(await reviewPayrollPeriod(context, result.snapshot.periodStart, result.snapshot.periodEnd, result.revision)) }
    catch { setResult(null); setError(true) }
    finally { await Promise.all([bounds.mutate(), invalidateHistory()]).catch(() => undefined) }
  }

  async function remit(form: FormData) {
    if (demo || !result || result.state !== 'closed') throw new Error('Not eligible')
    await recordPayment(context, {
      run: result.run, employee: form.get('employee'), kind: form.get('kind'), amount: Number(form.get('amount')),
      paid: form.get('paid'), reference: form.get('reference'),
    })
    // A failed refresh after recording evidence is not a failed payment. Require a fresh review.
    try { setResult(await reviewPayrollPeriod(context, result.snapshot.periodStart, result.snapshot.periodEnd)) }
    catch { setResult(null); setError(true) }
  }

  const b = result?.snapshot
  const selectClass = 'block h-10 w-full rounded-md border bg-background px-3'
  return <>
    <TopBarListState empty={demo || result || bounds.data?.nextStart ? false : tab === 'history' && !history.error
      ? emptyFromCount(history.rows?.length, history.filter === 'all' && !history.period && !history.offset) : undefined} />
    <TopBarPrimaryActions>
      {(demo || bounds.data) && <PeriodPicker demo={demo} bounds={bounds.data} result={result} open={openPeriod}
        disabled={busy || !!waitingStart || !!bounds.error || bounds.isValidating}/>}
    </TopBarPrimaryActions>
    <Tabs value={tab} onValueChange={setTab} className="min-h-full min-w-0">
      <StickyHeader><ListToolbar tabs={
        <TabsList aria-label={p('runs')} className="h-9 justify-start bg-muted/50">
          <TabsTrigger value="current">{p('currentTab')}</TabsTrigger>
          <TabsTrigger value="history">{p('historyTab')}</TabsTrigger>
        </TabsList>
      } controls={tab === 'history' ? <PayrollHistoryFilters history={history} /> : undefined} /></StickyHeader>
      <TabsContent value="history" className={`${reportBody} mt-0`}>
        <div id="payroll-history-results">
          <PayrollRunHistory history={history} busy={busy} open={(start, end) => { void openPeriod(start, end).catch(() => setError(true)) }} />
        </div>
      </TabsContent>
      <TabsContent value="current" className={`${reportBody} mt-0`}>
    {bounds.error && <div role="alert">{p('loadError')} <Button variant="outline" onClick={() => void bounds.mutate().catch(() => undefined)}>{t('common.retry')}</Button></div>}
    {waitingStart && !bounds.error && <p className="text-sm">{p('caughtUp', { start: waitingStart })}</p>}
    {(busy || bounds.isLoading) && <RunDetailSkeleton label={p('loading')}/>}
    {error && <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm">{p('reviewError')}</p>}
    {!bounds.isLoading && !busy && !error && !result && !waitingStart && !bounds.error && <p className="text-sm text-muted-foreground">{p('noCurrentRun')}</p>}
    {!busy && result && b && <>
      <RunDetail result={result} employeeFooter={result.state === 'draft' && <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-semibold">{p('close')}</p>
          <p className="text-muted-foreground">{p(b.blocked ? 'blockedHint' : 'closingHint')}</p>
        </div>
        <PayrollActionDialog title={p('release')} description={p('closingHint')} failure={p('reviewError')} disabled={!!demo || b.blocked} submit={close}>
          <p>{b.employer} · {b.periodStart} – {b.periodEnd}</p><p>{p('payDate')}: {b.payDate}</p>
          <p>{p('gross')}: {money(b.gross, b.currency)} · {p('net')}: {money(b.net, b.currency)}</p>
        </PayrollActionDialog>
      </div>}/>
      {result.state === 'closed' && <FinanceStatementCard title={p('record')} description={p('recordHint')} contentClassName="space-y-4 p-4 sm:p-6">
        <PayrollActionDialog wide disabled={!!demo} title={p('recordAction')} description={p('recordHint')} failure={p('remitError')} submit={remit}>
          <label>{p('employee')}<select name="employee" required className={selectClass}>
            {b.employees.map(employee => <option key={employee.employee} value={employee.employee}>{employee.name}</option>)}
          </select></label>
          <label>{p('liability')}<select name="kind" className={selectClass}>
            {['wages', 'withholding', 'contribution'].map(key => <option key={key} value={key}>{p(key)}</option>)}
          </select></label>
          <Field label={p('amountPaid', { currency: b.currency })} name="amount" type="number" min={0.01} step="0.01"/>
          <Field label={p('verifiedDate')} name="paid" type="date"/><Field label={p('reference')} name="reference"/>
        </PayrollActionDialog>
        {result.remittances.length > 0 && <ul className="divide-y border-t text-sm">{result.remittances.map(row => <li className="flex flex-wrap items-start justify-between gap-2 py-3" key={row.id}>
          <div className="min-w-0"><p className="break-words font-medium">{b.employees.find(employee => employee.employee === row.employee_id)?.name ?? row.employee_id}</p>
            <p className="break-all text-xs text-muted-foreground">{row.paid_on} · {p(row.kind)} · {row.reference}</p></div>
          <span className="font-mono tabular-nums">{money(row.amount, b.currency)}</span>
        </li>)}</ul>}
      </FinanceStatementCard>}
    </>}
      </TabsContent>
    </Tabs>
  </>
}