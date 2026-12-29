'use client'

import { ResultsSkeleton } from './people-skeletons'

import { useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Badge } from '@/app/components/ui/badge'
import { Button } from '@/app/components/ui/button'
import { ClipboardList } from '@/app/components/ui/icons'
import { EmptyState } from '@/app/components/ui/empty-state'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { readEnrollments } from './people-actions'
import { demoEnrollments, type PeopleSource } from './demo-people'
import type { Branch } from './people-contract'
import { Review } from './employee-review'
import { Pages } from './workspace'

export function EnrollmentQueue({scope,demo,branches,filter}:PeopleSource & {branches:Branch[];filter:string}) {
  const { t } = useLocalization()
  const opener=useRef<HTMLButtonElement>(null), fallback=useRef<HTMLDivElement>(null)
  const restoreFocus=()=>{if(opener.current?.isConnected) opener.current.focus(); else fallback.current?.focus()}
  const [offset, setOffset] = useState(0)
  const [expanded, setExpanded] = useState<string | null>(null)
  const queue = useSWR(scope ? ['enrollments',scope,filter,offset] : null,scope ? ()=>readEnrollments(scope,filter,offset) : null)
  const data = demo ? demoEnrollments(demo,filter) : queue.data
  const {mutate} = useSWRConfig()
  const refresh = () => Promise.all([
    queue.mutate(),
    mutate(key => Array.isArray(key) && ['org-directory', 'org-departments'].includes(key[0]), undefined),
  ])
  const branchName = (id:string|null) => branches.find(branch=>branch.id===id)?.name || id || t('workforce.hr.unassigned')
  if(queue.error) return <p role="alert">{t('workforce.hr.unavailable')}</p>
  if(!data) return <ResultsSkeleton view="enrollments" label={t('workforce.hr.loading')}/>
  const selected=data.employees.find(employee=>employee.id===expanded)
  return <div ref={fallback} tabIndex={-1}>
    {data.employees.length ? <div className="overflow-hidden rounded-lg border bg-card">
      <Table aria-label={t('workforce.hr.enrollments')} className="table-auto [&_td]:px-3 [&_td]:py-1.5 [&_th]:h-9 [&_th]:px-3 [&_th]:text-xs">
        <TableHeader className="bg-muted/40"><TableRow>
          {['employee','state','branch','action'].map(key=><TableHead scope="col" key={key} className={key==='branch'?'hidden sm:table-cell':undefined}>{t(`workforce.hr.${key}`)}</TableHead>)}
        </TableRow></TableHeader>
        <TableBody>{data.employees.map(e=><TableRow key={e.id} data-state={expanded===e.id?'selected':undefined}>
            <TableCell><div className="break-words font-medium [overflow-wrap:anywhere]">{e.display_name}</div><span className="text-xs text-muted-foreground">{t(e.claimed?'workforce.hr.claimed':'workforce.hr.unclaimed')}</span></TableCell>
            <TableCell><Badge variant={e.enrollment_state==='active'?'secondary':'outline'}>{t(`workforce.hr.state.${e.enrollment_state}`)}</Badge></TableCell>
            <TableCell className="hidden text-sm sm:table-cell">{branchName(e.location_id || e.requested_location_id)}</TableCell>
            <TableCell><Button size="sm" variant="outline" aria-haspopup="dialog" aria-expanded={expanded===e.id} aria-label={t('workforce.hr.reviewEmployee',{name:e.display_name})} onClick={ev=>{opener.current=ev.currentTarget;setExpanded(e.id)}}>{t(expanded===e.id?'workforce.hr.close':'workforce.hr.reviewAction')}</Button></TableCell>
          </TableRow>)}</TableBody>
      </Table>
    </div> : <EmptyState variant="fancy" className="min-h-48" icon={<ClipboardList/>} title={t('workforce.hr.empty')} description={t('workforce.hr.emptyHint')}/>}
    {selected && <Review restoreFocus={restoreFocus} key={selected.id} scope={scope} employee={selected} branches={branches} refresh={refresh} close={()=>setExpanded(null)}/>}
    <Pages offset={offset} more={data.more} go={n=>{setExpanded(null);setOffset(n)}}/>
  </div>
}
