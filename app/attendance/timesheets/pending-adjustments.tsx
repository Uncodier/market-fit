'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { AttendanceRowsSkeleton } from '../components/attendance-skeletons'
import { Button } from '@/app/components/ui/button'
import { listPendingAdjustments } from './actions'

import { TimesheetSection, useTimesheetCopy } from './presentation'

export function PendingAdjustments({ siteId, actorId }: { siteId: string; actorId: string }) {
  const {text} = useTimesheetCopy()
  const [cursor, setCursor] = useState<{ before: string; id: string } | null>(null)
  const {data, error, mutate} = useSWR(['late-time',actorId,siteId,cursor], () => listPendingAdjustments({siteId,cursor}))
  const rows = data?.slice(0,20), last = rows?.at(-1)
  return <TimesheetSection id="adjustments" title={text('adjustments')} description={text('adjustmentsHint')}>
    {error ? <p role="alert">{text('adjustmentsError')}</p> : !rows ? <AttendanceRowsSkeleton label={text('adjustmentsLoading')} /> : !rows.length ? <p>{text('adjustmentsEmpty')}</p> :
      <ul>{rows.map(a => <li className="break-words border-t py-2" key={a.id}>
        <strong>{a.display_name}</strong> · {a.branch} · {text('payWeek',{date:a.period_start})}
        <details><summary>{a.correction_id ? text('correction') : text('timeFor',{date:a.work_date ?? '—'})} · {text('evidence')}</summary>
          <p>{text('frozen',{employee:a.employee_id,run:a.run_id,at:a.recorded_at})}</p>
          {Array.isArray(a.evidence) ? a.evidence.map(r => <p key={r.start_source_id}>{r.start_at} – {r.end_at} · {text('events',{count:r.minutes ?? '—',start:r.start_source_id,end:r.end_source_id ?? '—'})}</p>) :
            <p>{text('correction')} {a.correction_id} · {text(a.evidence.action)} · {a.evidence.originalAt ?? text('missing')} → {a.evidence.proposedAt}</p>}
        </details>
      </li>)}</ul>}
    <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => {setCursor(null); if (!cursor) void mutate()}}>{text('refreshAdjustments')}</Button>
      {!error && data && data.length>20 && last && <Button variant="outline" onClick={() => setCursor({before:last.recorded_at,id:last.id})}>{text('older')}</Button>}</div>
  </TimesheetSection>
}