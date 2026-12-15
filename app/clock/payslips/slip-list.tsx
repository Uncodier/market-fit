'use client'

import Link from 'next/link'
import { ClockCard, useClockText } from '../clock-presentation'

type Slip = { id: string; employer: string; period: string; periodEnd: string }
export function SlipList({ rows, page }: { rows: Slip[] | null; page: number }) {
  const { text } = useClockText()
  return <ClockCard titleKey="slipsTitle">
    <Link prefetch={false} className="justify-self-start underline underline-offset-4" href="/clock">{text('title')}</Link>
    <p className="rounded-md border bg-muted/30 p-3 text-muted-foreground">{text('slipsInfo')}</p>
    {!rows ? <p role="alert">{text('slipsError')}</p> : rows.length ? <ul className="divide-y rounded-md border">{rows.map(s => <li className="p-3" key={s.id}>
      <a href={`/clock/payslips/${s.id}`} download className="flex flex-wrap items-center justify-between gap-2 rounded-sm">
        <span className="min-w-0"><strong className="block break-words font-medium">{s.employer}</strong><span className="text-muted-foreground">{text('payPeriod',{start:s.period,end:s.periodEnd})}</span></span>
        <span className="font-medium underline underline-offset-4">{text('download')}</span>
      </a>
    </li>)}</ul> : <p>{text('slipsEmpty')}</p>}
    {rows && <div className="flex flex-wrap gap-4 text-sm underline underline-offset-4">{page > 1 && <Link prefetch={false} href={`/clock/payslips?page=${page-1}`}>{text('previous')}</Link>}
      {page < 2000 && rows.length===50 && <Link prefetch={false} href={`/clock/payslips?page=${page+1}`}>{text('older')}</Link>}</div>}
  </ClockCard>
}
