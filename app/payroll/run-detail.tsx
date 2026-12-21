'use client'

import type { ReactNode } from 'react'
import type { z } from 'zod'
import type { review } from '@/lib/payroll/contracts'
import { BaseKpiWidget } from '@/app/components/dashboard/base-kpi-widget'
import { StatusDot } from '@/app/components/documents/document-list'
import { AlertTriangle } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { FinanceStatementCard, FinanceStatementTotal } from '@/app/finance/components/statement-card'
import { EmployeeTotals } from './employee-totals'
import { usePayrollText } from './workspace'

export type RunPeriod = { start: string; end: string; scheduleKey?: string }
export type Run = z.infer<typeof review>

function AmountRow({ label, amount }: { label: string; amount: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-6">
    <dt>{label}</dt><dd className="ml-auto break-all text-right font-mono tabular-nums">{amount}</dd>
  </div>
}

export function RunDetail({ result, employeeFooter }: { result: Run; employeeFooter?: ReactNode }) {
  const { p, money } = usePayrollText()
  const { t, locale } = useLocalization()
  const b = result.snapshot
  const amount = (value: number) => money(value, b.currency)
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const date = (iso: string) => dateFormat.format(new Date(`${iso}T00:00:00Z`))
  const period = t('accounting.kpi.forPeriod', { from: date(b.periodStart), to: date(b.periodEnd) })
  const cost = b.gross + b.contribution
  const flagged = b.employees.reduce((total, employee) => total + employee.lines.reduce((sum, line) => sum + line.segments.reduce((n, s) => n + s.flagged, 0), 0), 0)
  return <section className="min-w-0 space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1"><h2 className="break-words text-lg font-semibold">{b.employer}</h2>
        <p className="text-sm">{period} · {b.frequency && `${p(`frequency.${b.frequency}`)} · `}{p('payDate')}: {date(b.payDate)}</p>
        <p className="break-all text-xs text-muted-foreground">{p('runId')}: <span className="font-mono">{result.run}</span></p>
      </div>
      <StatusDot status={result.state} label={p(result.state)} />
    </header>
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
      <BaseKpiWidget isLoading={false} title={p('gross')} value={amount(b.gross)} changeText={period}/>
      <BaseKpiWidget isLoading={false} title={p('net')} value={amount(b.net)} changeText={period}/>
      <BaseKpiWidget isLoading={false} title={p('statementCost')} value={amount(cost)} changeText={period}/>
    </div>
    <FinanceStatementCard title={p('statementTitle')} description={period}>
      <section className="py-4">
        <h3 className="mb-2 px-4 text-sm font-medium uppercase tracking-wider text-muted-foreground sm:px-6">{p('statementEarnings')}</h3>
        <dl><AmountRow label={p('gross')} amount={amount(b.gross)}/>
          <AmountRow label={p('withholding')} amount={amount(b.withholding ? -b.withholding : 0)}/></dl>
      </section>
      <FinanceStatementTotal emphasis={false} label={p('net')} value={amount(b.net)}/>
      <section className="border-t bg-muted/5 py-4">
        <h3 className="mb-2 px-4 text-sm font-medium uppercase tracking-wider text-muted-foreground sm:px-6">{p('statementCosts')}</h3>
        <dl><AmountRow label={p('gross')} amount={amount(b.gross)}/>
          <AmountRow label={p('contribution')} amount={amount(b.contribution)}/></dl>
      </section>
      <FinanceStatementTotal emphasis label={p('statementCost')} value={amount(cost)}/>
    </FinanceStatementCard>
    {flagged > 0 && <p role="status" className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm"><AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0"/>{p('flagged', { flagged })}</p>}
    <EmployeeTotals result={result} period={period} footer={employeeFooter}/>
  </section>
}