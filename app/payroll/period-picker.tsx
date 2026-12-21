'use client'

import { useState } from 'react'
import { Input } from '@/app/components/ui/input'
import { Button } from '@/app/components/ui/button'
import { CalendarDays } from '@/app/components/ui/icons'
import { PayrollActionDialog } from './action-dialog'
import type { getPayrollPeriodContext } from './actions'
import type { Context } from './configuration'
import type { Run, RunPeriod } from './run-detail'
import { usePayrollText } from './workspace'

type Bounds = Awaited<ReturnType<typeof getPayrollPeriodContext>>
type ScheduledPeriods = NonNullable<Bounds['periods']>

function periodId(period: RunPeriod) {
  return `${period.start}:${period.end}:${period.scheduleKey}`
}

function ScheduledPicker({ periods, result }: { periods: ScheduledPeriods; result: Run | null }) {
  const { p } = usePayrollText()
  const [id, setId] = useState(() => result?.state === 'draft' ? periodId({
    start: result.snapshot.periodStart, end: result.snapshot.periodEnd, scheduleKey: result.scheduleKey,
  }) : '')
  const selected = periods.find(period => periodId(period) === id)
  const details = (period: ScheduledPeriods[number]) =>
    `${p(`frequency.${period.frequency}`)} · ${p('payDate')}: ${period.payDate} · ${p('historyEmployees')}: ${period.employeeCount}`
  return <>
    <label className="grid min-w-0 gap-1 text-sm font-medium">{p('historyPeriod')}
      <select required name="period" className="h-10 w-full min-w-0 rounded-md border bg-background px-3"
        value={selected ? id : ''} onChange={event => setId(event.target.value)}>
        <option disabled value="">{p('chooseScheduledPeriod')}</option>
        {periods.map(period => <option key={periodId(period)} value={periodId(period)}>
          {period.start} – {period.end} · {details(period)}
        </option>)}
      </select>
    </label>
    {selected && <p className="text-sm text-muted-foreground">{details(selected)}</p>}
  </>
}

function maxEnd(start: string, latestEnd: string) {
  const ms = Date.parse(`${start}T00:00:00Z`)
  if (!Number.isFinite(ms) || Date.parse(latestEnd) - ms <= 365 * 86400000) return latestEnd
  return new Date(ms + 365 * 86400000).toISOString().slice(0, 10)
}

function DateFields({ bounds, draft }: { bounds: Bounds; draft: Run | null }) {
  const { p } = usePayrollText()
  const [start, setStart] = useState(bounds.nextStart ?? draft?.snapshot.periodStart ?? '')
  return <>
    <label className="grid gap-1 text-sm font-medium">{p('periodStart')}<Input type="date" name="start" required readOnly={!!bounds.nextStart}
      max={bounds.latestEnd} value={start} onChange={e => setStart(e.target.value)}/></label>
    <label className="grid gap-1 text-sm font-medium">{p('periodEnd')}<Input type="date" name="end" required
      min={start} max={maxEnd(start, bounds.latestEnd)} defaultValue={draft?.snapshot.periodStart === start ? draft.snapshot.periodEnd : ''}/></label>
    <p className="text-sm text-muted-foreground">{p(bounds.nextStart ? 'nextPeriodHint' : 'firstPeriodHint', { latest: bounds.latestEnd })}</p>
  </>
}

export function PeriodPicker({ demo, bounds, result, open, disabled }: {
  demo: Context['demo']; bounds?: Bounds; result: Run | null; disabled: boolean
  open: (period: RunPeriod) => Promise<void>
}) {
  const { p } = usePayrollText()
  const label = p('loadRun')
  const periods = bounds?.periods
  return <PayrollActionDialog title={p('calculate')} description={p(demo ? 'demoPeriodHint' : periods ? 'scheduledPeriodHint' : 'calculateHint')}
    action={label} failure={p('reviewError')} disabled={disabled}
    trigger={<Button type="button" size="sm" disabled={disabled} className="gap-2 !px-2.5 sm:!px-4" aria-label={label} title={label}>
      <CalendarDays className="size-4 shrink-0" aria-hidden/><span className="hidden sm:inline">{label}</span>
    </Button>}
    submit={async form => {
      if (!demo && periods) {
        const id = form.get('period')
        const period = periods.find(candidate => periodId(candidate) === id)
        if (!period) throw new Error('Invalid scheduled period')
        return open(period)
      }
      const start = form.get('start')
      if (typeof start !== 'string' || !start) throw new Error('Missing start date')
      if (demo && (start === demo.closedStart || start === demo.draftStart)) {
        return open({ start, end: start === demo.closedStart ? demo.closedEnd : demo.draftEnd })
      }
      const end = form.get('end')
      if (!bounds || typeof end !== 'string' || !end || (bounds.nextStart && start !== bounds.nextStart)
        || end < start || end > maxEnd(start, bounds.latestEnd)) throw new Error('Invalid period')
      await open({ start, end })
    }}>
    {demo ? <label className="grid gap-1 text-sm font-medium">{p('historyPeriod')}
      <select required name="start" className="h-10 rounded-md border bg-background px-3" defaultValue={result?.snapshot.periodStart ?? demo.draftStart}>
        <option value={demo.draftStart}>{demo.draftStart} – {demo.draftEnd} · {p('draft')}</option>
        <option value={demo.closedStart}>{demo.closedStart} – {demo.closedEnd} · {p('closed')}</option>
      </select></label> : periods ? <ScheduledPicker periods={periods} result={result}/> :
      bounds && <DateFields key={`${bounds.nextStart}:${bounds.latestEnd}`} bounds={bounds} draft={result?.state === 'draft' ? result : null}/>}
  </PayrollActionDialog>
}