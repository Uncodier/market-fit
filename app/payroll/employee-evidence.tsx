'use client'

import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { Run } from './run-detail'
import { usePayrollText } from './workspace'

type Employee = Run['snapshot']['employees'][number]
const issueKeys: Record<string, string> = {
  'Unapproved or unresolved time': 'issueTime',
  'Worked time outside contract': 'issueOutside',
  'No approved payable minutes for hourly assignment': 'issueMinutes',
  'Fixed salary overtime requires a separate approved valuation': 'issueFixed',
  'Confirm final contract date for inactive employee': 'issueInactive',
  'Confirm employment and last employment day with HR': 'issueEmployment',
  'Missing effective contract': 'issueContract',
}

export function EmployeeEvidenceDialog({ employee, currency, period }: { employee: Employee; currency: string; period: string }) {
  const { p, money } = usePayrollText()
  const { t, locale } = useLocalization()
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 })
  return <Dialog><DialogTrigger asChild><Button type="button" variant="link" className="h-auto max-w-full whitespace-normal px-0 py-1 text-left [overflow-wrap:anywhere]">{employee.name}</Button></DialogTrigger>
    <DialogContent size="lg"><DialogHeader><DialogTitle className="break-words">{employee.name}</DialogTitle>
      <DialogDescription>{p('statementTitle')} · {period}</DialogDescription>
    </DialogHeader><DialogBody className="space-y-4 text-sm">
      {employee.issues.length > 0 && <ul className="list-disc space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 py-3 pl-8 pr-4">
        {employee.issues.map((issue, index) => <li key={index}>{issueKeys[issue] ? p(issueKeys[issue]) : issue}</li>)}
      </ul>}
      {!employee.lines.length && <p className="text-muted-foreground">{p('detailNoLines')}</p>}
      {employee.lines.map(line => <section className="overflow-hidden rounded-lg border" key={line.contract.id}>
        <header className="border-b bg-muted/10 px-4 py-3">
          <h3 className="break-words font-semibold">{line.contract.contract_type} · {p(line.contract.basis)} {line.contract.basis === 'fixed' && p(`rateUnit.${line.contract.rate_unit ?? 'weekly'}`)}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{line.contract.starts} – {line.contract.ends === '9999-12-31' ? p('openEnd') : line.contract.ends}</p>
          <p className="mt-1 text-muted-foreground">{line.contract.basis === 'fixed' ? money(line.contract.rate, currency) :
            p('rateDetail', { rate: number.format(line.contract.rate), currency, ordinary: number.format(line.ordinaryMinutes), extra: number.format(line.extraMinutes), multiplier: number.format(line.contract.multiplier) })}</p>
        </header>
        {!!line.earnings?.length && <ul aria-label={p('earnings')} className="divide-y border-b px-4">
          {line.earnings.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{item.day} · {p(item.kind)} · {item.description}</span>
            <span className="font-mono tabular-nums">{money(item.amount,currency)}</span>
          </li>)}
        </ul>}
        <dl className="space-y-2 px-4 py-3">
          {(['gross', 'withholding', 'contribution'] as const).map(key => <div className="flex flex-wrap items-baseline justify-between gap-x-3" key={key}>
            <dt>{p(key)} {key !== 'gross' && `(${number.format(line.contract[`${key}_pct`])}%)`}</dt>
            <dd className="ml-auto font-mono tabular-nums">{money(line[key], currency)}</dd>
          </div>)}
        </dl>
        {(line.contract.basis === 'hourly' || line.segments.length > 0) && <details className="border-t px-4 py-3"><summary className="cursor-pointer font-medium">{p('evidence')} ({number.format(line.segments.length)})</summary>
          {line.contract.basis === 'fixed' && <p className="mt-2 text-muted-foreground">{p('trackedTime',{minutes:line.ordinaryMinutes+line.extraMinutes})}</p>}
          {!line.segments.length && <p className="mt-2 text-muted-foreground">{p('detailNoSegments')}</p>}
          <ul className="divide-y">{line.segments.map(segment => <li className="space-y-1 py-3" key={`${segment.evidence.interval_id}:${segment.evidence.day}`}>
            <time dateTime={segment.evidence.day}>{segment.evidence.day}</time>
            <dl>{[[t('workforce.hr.branch'), segment.evidence.branch], [p('approval'), segment.evidence.approval_id], [p('interval'), segment.evidence.interval_id]].map(([label, id]) => <div className="flex flex-wrap justify-between gap-x-3" key={label}>
              <dt className="text-muted-foreground">{label}</dt><dd className="break-all font-mono text-xs">{id}</dd>
            </div>)}</dl>
            {segment.flagged > 0 && <p>{p('segmentFlag', { flagged: segment.flagged, daily: segment.overDailyCap, weekly: segment.overWeeklyCap })}</p>}
          </li>)}</ul>
        </details>}
      </section>)}
    </DialogBody></DialogContent>
  </Dialog>
}