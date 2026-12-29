'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { detailViewHref } from '@/lib/navigation/detail-view-navigation'
import { CollectionGroupingBoard } from '@/app/components/ui/collection-grouping-board'
import { destinations, jobHref } from './destinations'
import { type ReactNode, useState } from 'react'
import { JobActions } from './job-actions'
import { Table, TableBody, TableHeader, TableRow, TableCell } from '@/app/components/ui/table'
import {
  DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName,
} from '@/app/components/documents/document-list'
import type { Application, Opening, Save, Workspace } from './model'

export type CollectionProps = {
  data:Workspace; select:(row:Application,ordered?:Application[])=>void
  profile:(row:Application)=>string|undefined; linkJobs:boolean
}

export function CollectionTable({ headers, children, title }: {
  headers: string[]; children: ReactNode; title: string
}) {
  return <div className={documentListShellClassName()}>
    <Table className="min-w-[42rem] table-auto" aria-label={title}>
      <TableHeader><TableRow>{headers.map(label => <DocumentListHead key={label}>{label}</DocumentListHead>)}</TableRow></TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  </div>
}

const colors: Record<string, string> = {
  Open: 'active', Internal: 'qualified', Filled: 'completed', Applied: 'new', Screening: 'consideration',
  Interview: 'qualified', Offer: 'retention', Hired: 'completed', Declined: 'lost', Rejected: 'lost',
  Accepted: 'completed', Sent: 'new', Approved: 'qualified', Talent: 'retention',
}

export function Status({ label }: { label: string }) {
  return <StatusDot chip label={label} status={colors[label] ?? label} />
}

export function openingName(row: Pick<Application,'job'>, data: Workspace) {
  return row.job ? data.jobs.find(j => j.id === row.job)?.title ?? 'Unavailable opening' : 'Talent pool'
}

export function OpeningLink({row,data,linkJobs}:{row:Application;data:Workspace;linkJobs:boolean}) {
  const label=openingName(row,data)
  if (!linkJobs || !row.job || !data.jobs.some(j=>j.id===row.job)) return <span>{label}</span>
  return <Link prefetch={false} className="relative z-10 break-words hover:underline" href={jobHref(row.job)}
    onClick={event=>event.stopPropagation()}>{label}</Link>
}

export function CandidateLink({row,select,profile,children,className,ordered}:Pick<CollectionProps,'select'|'profile'> & {
  row:Application;children:ReactNode;className:string;ordered?:Application[]
}) {
  const href=profile(row)
  if (!href) return <button type="button" className={className} onClick={event=>{
    event.stopPropagation();select(row,ordered)
  }}>{children}</button>
  return <Link href={href} prefetch={false} className={className} onClick={event=>{
    event.stopPropagation()
    if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0) return
    event.preventDefault();select(row,ordered)
  }}>{children}</Link>
}

export function CandidateCell({row,secondary,...props}:Pick<CollectionProps,'select'|'profile'> & {
  row:Application;secondary?:string;ordered?:Application[]
}) {
  return <TableCell><CandidateLink {...props} row={row} className="block max-w-64 rounded-md text-left hover:underline">
    <EntityCell name={row.name} secondary={secondary} secondaryMono={false}/>
  </CandidateLink></TableCell>
}

export function followUp(row: Application, data: Workspace, now: number) {
  if (row.erased) return 'Personal data removed'
  if (row.due && data.role === 'owner') return 'Retention review due'
  if (row.stage === 'Talent') return row.consent?'Available for future roles':'Contact permission withdrawn'
  if (row.stage === 'Hired' && data.role === 'owner') return row.contract ? 'Contract linked' : 'Contract pending'
  if (row.stage === 'Offer' && row.offer && data.role === 'owner') {
    switch (row.offer.state) {
      case 'Accepted': return 'Awaiting HR'
      case 'Sent': return `Expires ${row.offer.expires}`
      case 'Draft': return 'Awaiting approval'
      case 'Approved': return 'Ready to send'
      default: return `Offer ${row.offer.state.toLowerCase()}`
    }
  }
  if (row.stage === 'Applied') return 'Review application'
  if (row.stage === 'Screening') return 'Screen candidate'
  if (row.stage !== 'Interview') return '—'
  const slots = row.interviews.filter(i => !i.cancelled)
  if (slots.some(i => !i.rating && Date.parse(i.ends) <= now)) return 'Feedback due'
  const next = slots.filter(i => Date.parse(i.ends) > now).sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts))[0]
  if (next) return new Date(next.starts).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })
  return slots.length ? 'Feedback recorded' : 'No scheduled interview'
}

export function Applications({ data, select, profile, linkJobs }: CollectionProps) {
  const [now] = useState(() => Date.now())
  return <CollectionTable title="Applications" headers={['Candidate', 'Opening', 'Stage', 'Follow-up']}>
    {data.rows.map(row => <DocumentListRow key={row.id} onClick={() => select(row)}>
      <CandidateCell {...{row,select,profile}} secondary={row.created.slice(0, 10)} />
      <TableCell className="max-w-xs break-words"><OpeningLink {...{row,data,linkJobs}}/></TableCell>
      <TableCell><Status label={row.stage} /></TableCell>
      <TableCell>{followUp(row, data, now)}</TableCell>
    </DocumentListRow>)}
  </CollectionTable>
}

export function Candidates({ data, select, profile, linkJobs }: CollectionProps) {
  if (data.role !== 'owner' && data.role !== 'recruiter') return null
  return <CollectionTable title="Candidates" headers={['Candidate', 'Latest submission', 'Received', 'Stage', 'Contact permission']}>
    {data.rows.map(row => <DocumentListRow key={row.candidate} onClick={() => select(row)}>
      <CandidateCell {...{row,select,profile}} secondary={row.email} />
      <TableCell className="max-w-xs break-words"><OpeningLink {...{row,data,linkJobs}}/></TableCell>
      <TableCell>{row.created.slice(0, 10)}</TableCell>
      <TableCell><Status label={row.stage} /></TableCell>
      <TableCell>{row.consent ? 'Future roles' : row.stage==='Talent'?'Withdrawn':'This application only'}</TableCell>
    </DocumentListRow>)}
  </CollectionTable>
}

export function Offers({ data, select, profile, linkJobs }: CollectionProps) {
  if (data.role !== 'owner' && data.role !== 'approver') return null
  return <CollectionTable title="Offers" headers={['Candidate', 'Opening', 'Latest offer', 'Rate', 'Expires', 'Start date', 'Stage']}>
    {data.rows.map(row => {
      const offer = row.offer
      if (!offer) return null
      return <DocumentListRow key={offer.id} onClick={() => select(row)} accent={offer.state === 'Expired' ? 'due' : 'none'}>
        <CandidateCell {...{row,select,profile}} />
        <TableCell><OpeningLink {...{row,data,linkJobs}}/></TableCell>
        <TableCell><Status label={offer.state} /></TableCell>
        <TableCell className="whitespace-nowrap tabular-nums">{offer.rate.toLocaleString('en')} {offer.currency} / {offer.unit}</TableCell>
        <TableCell>{offer.expires}</TableCell><TableCell>{offer.starts}</TableCell>
        <TableCell>{row.stage}</TableCell>
      </DocumentListRow>
    })}
  </CollectionTable>
}

type JobActionsProps = { data: Workspace; save?: Save; edit: (id:string)=>void }

export function Jobs({ jobs, site, board, ...actions }: JobActionsProps & {jobs:Opening[]; site:string; board:boolean}) {
  const router=useRouter()
  const base=destinations.Jobs.href
  const visit=(job:Opening,ordered:Opening[])=>router.push(detailViewHref(site,base,job.id,ordered))
  const title=(job:Opening,ordered:Opening[])=><Link href={`${base}/${job.id}`} prefetch={false}
    className="block min-w-0 break-words text-left font-medium hover:underline" onClick={event=>{
      event.stopPropagation()
      if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0) return
      event.preventDefault()
      visit(job,ordered)
    }}>{job.title}</Link>
  if (board) return <CollectionGroupingBoard<Opening> getKey={job=>job.id}
    groups={Array.from(new Set(jobs.map(job=>job.state)),state=>({key:state,label:state,rows:jobs.filter(j=>j.state===state)}))}
    renderCard={(job,ordered)=><article className="relative space-y-2 rounded-lg border bg-background p-4 text-sm shadow-sm hover:border-primary [&_a]:after:absolute [&_a]:after:inset-0">
      {title(job,ordered)}<p className="text-muted-foreground">{job.department} · {job.location}</p>
      <p>{job.filled} / {job.capacity} positions filled</p>
    </article>}/>
  const manage=actions.data.role==='owner' && !!actions.save
  const columns=['Opening','Location','Filled / total','Status']
  return <CollectionTable title="Jobs" headers={manage ? [...columns,''] : columns}>
    {jobs.map(job=><DocumentListRow key={job.id} onClick={()=>visit(job,jobs)}>
      <TableCell className="max-w-sm">
        {title(job,jobs)}<span className="text-xs text-muted-foreground">{job.department}</span>
      </TableCell>
      <TableCell className="max-w-56 break-words">{job.location}{!job.active && <p className="text-xs text-destructive">Inactive branch</p>}</TableCell>
      <TableCell className="tabular-nums">{job.filled} / {job.capacity}</TableCell>
      <TableCell><Status label={job.state} /></TableCell>
      {manage && <TableCell className="w-14 text-right" onClick={event=>event.stopPropagation()}><JobActions job={job} {...actions}/></TableCell>}
    </DocumentListRow>)}
  </CollectionTable>
}