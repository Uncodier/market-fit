'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { useState } from 'react'
import { PayrollActionDialog } from '../action-dialog'
import useSWR from 'swr'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Button } from '@/app/components/ui/button'
import { PayrollWorkspace, usePayrollText } from '../workspace'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import type { Context } from '../configuration'
import { getClosedPayrollRuns, getPayrollAccounting, postPayrollJournals } from './actions'
import { demoPayrollMapping } from '../demo-accounts'
import { payrollAccountingSettingsHref } from '../access'

function Controls({ context }: { context: Context }) {
  const { p, money } = usePayrollText()
  const [offset, setOffset] = useState(0)
  const demo = context.demo
  const [selected, select] = useState(demo?.closedRunId ?? '')
  const [message, setMessage] = useState('')
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof postPayrollJournals>> | null>(null)
  const settings = useSWR(demo ? null : ['payroll-accounting', context.actor, context.site], () => getPayrollAccounting(context), { keepPreviousData: false })
  const runs = useSWR(!demo && settings.data && !settings.error ? ['payroll-closed',context.actor,context.site,offset] : null, () => getClosedPayrollRuns(context, offset), { keepPreviousData: false })
  const configuration = demo ? { mapping: demoPayrollMapping, lockedThrough: null } : settings.data
  const closedRuns = demo ? [{ id: demo.closedRunId, period: demo.closedStart, periodEnd: demo.closedEnd, payDate: demo.paidOn, currency: demo.currency, gross: demo.closed.gross }] : runs.data
  if (settings.error || runs.error) return <p role="alert">{p('accountingError')}</p>
  if (!configuration || !closedRuns) return <PayrollPanelSkeleton view="accounting" label={p('accountingLoading')}/>
  const { mapping, lockedThrough } = configuration

  const run = closedRuns.find(row => row.id === selected)
  function choose(id: string) { select(id); setMessage(''); setReceipt(null) }
  return <>
    <FinanceStatementCard title={p('post')} description={p('postHint')} action={
      <Button asChild variant="outline" size="sm"><NavigationLink href="/finance?source=payroll">{p('reports')}</NavigationLink></Button>}>
      <div className="grid divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0"><div className="min-w-0 space-y-4 p-6">
      {closedRuns.length ? <label className="grid gap-3 text-sm font-medium text-muted-foreground">{p('closedWeek')}<select key={offset} required name="run" value={selected} onChange={e => choose(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-foreground">
        <option value="">{p('chooseClosed')}</option>
        {closedRuns.map(r => <option key={r.id} value={r.id}>{r.period}{r.periodEnd && ` – ${r.periodEnd}`}{r.payDate && ` · ${p('payDate')}: ${r.payDate}`} · {p('gross')} {money(r.gross,r.currency)} · {r.id.slice(0,8)}</option>)}
      </select></label> : <p className="text-sm text-muted-foreground">{p('noClosed')}</p>}
      {(offset > 0 || closedRuns.length === 25) && <div className="flex flex-wrap gap-2">{offset > 0 && <Button variant="outline" type="button" onClick={() => { choose(''); setOffset(offset-25) }}>{p('newer')}</Button>}
        {closedRuns.length === 25 && <Button variant="outline" type="button" onClick={() => { choose(''); setOffset(offset+25) }}>{p('older')}</Button>}</div>}
      </div><div className="space-y-2 bg-muted/5 p-6"><h3 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">{p('gross')}</h3>
        <p className="font-mono text-xl font-bold tabular-nums">{run ? money(run.gross,run.currency) : '—'}</p>
        <p className="text-sm text-muted-foreground">{lockedThrough ? p('locked',{date:lockedThrough}) : p('unlocked')}</p>
      </div></div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t bg-muted/10 px-6 py-4">
      {demo && <NavigationLink className="text-sm underline" href="/accounting/entries?source=payroll">{p('journals')}</NavigationLink>}
      {!mapping && <NavigationLink className="text-sm underline underline-offset-4" href={payrollAccountingSettingsHref}>{p('configureBeforePosting')}</NavigationLink>}
      <PayrollActionDialog title={p('postAction')} disabled={!!demo || !mapping || !run} description={p('postHint')} failure={p('accountOperationError')} submit={async () => {
        if (demo || !mapping || !run) throw new Error('No eligible run')
        setReceipt(null); setMessage(''); setReceipt(await postPayrollJournals(context,run.id)); setMessage(p('posted',{run:run.id}))
      }}>{run && <p>{p('closedWeek')}: {run.period} · {p('gross')} {money(run.gross,run.currency)}</p>}</PayrollActionDialog>
      </div>
    </FinanceStatementCard>
    {receipt && <div role="status"><FinanceStatementCard title={p('postingReceipt')} description={message} action={
      <Button asChild variant="outline" size="sm"><NavigationLink href="/accounting/entries">{p('journals')}</NavigationLink></Button>}>
      <div className="divide-y text-sm"><p className="break-words px-6 py-4">{p('accrual',{journal:receipt.accrual ?? p('noAccrual')})}</p>
      <div className="px-6 py-4"><p>{p('settlements',{count:receipt.settlements.length})}</p>
      <ul className="space-y-1 font-mono text-muted-foreground">{receipt.settlements.map(id => <li className="break-all" key={id}>{id}</li>)}</ul></div></div>
    </FinanceStatementCard></div>}
  </>
}

export default function PayrollAccountingPage() {
  return <PayrollWorkspace view="accounting">{context => <Controls context={context} />}</PayrollWorkspace>
}
