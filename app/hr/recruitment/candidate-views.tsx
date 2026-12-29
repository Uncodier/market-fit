'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { Pending } from '@/app/components/skeletons/collection-loading'
import { ListSkeleton } from '../people-skeletons'
import { ActivityShape } from './skeletons'
import { Briefcase, FileText } from '@/app/components/ui/icons'
import type { Scope } from '../people-contract'
import { reviewSubmission } from './actions'
import { followUp, openingName, Status } from './collections'
import { candidateHref } from './destinations'
import type { Application, CandidateWorkspace } from './model'

type Props = { data:CandidateWorkspace; row:Application; scope?:Scope }
type ReviewData = Awaited<ReturnType<typeof reviewSubmission>>

function useReview(scope:Scope|undefined,data:CandidateWorkspace) {
  const {candidate,id,version}=data.rows[0]
  // Reviewing a submission is audited. Do not preload every CV on the profile.
  return useSWR(scope ? ['candidate-review',scope,data.role,candidate,id,version] : null,
    ()=>reviewSubmission(scope,id),{revalidateOnFocus:false,shouldRetryOnError:false})
}

export function Submissions({data}:{data:CandidateWorkspace}) {
  const row=data.rows[0]
  return <nav aria-label="Candidate submissions" className="min-w-0">
    <h2 className="mb-3 font-semibold">Applications · {data.submissions.length}</h2>
    <div className="divide-y rounded-lg border">
      {data.submissions.map(item=><Link key={item.id} prefetch={false} href={candidateHref(row.candidate,item.id)}
        aria-current={item.id===row.id?'page':undefined}
        className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm hover:bg-accent aria-[current=page]:bg-muted/60">
        <span className="min-w-0">
          <span className="block font-medium">{openingName(item,data)}</span>
          <span className="text-xs text-muted-foreground">Submitted {item.created.slice(0,10)}{item.id===row.id?' · Selected':''}</span>
        </span>
        <Status label={item.stage}/>
      </Link>)}
    </div>
  </nav>
}

const events:Record<string,string>={
  Applied:'Application received',Talent:'Joined the talent pool',apply:'Application recorded',
  interview:'Interview scheduled',reschedule:'Interview rescheduled',cancel_interview:'Interview cancelled',
  evaluate:'Interview feedback recorded',stage:'Stage changed',offer:'Offer prepared',approve:'Offer approved',
  send:'Offer sent externally',respond:'Offer response',resolve:'Application closed',hire:'Hire confirmed',contract:'Contract linked',
}

function eventTitle(event:string) {
  const [action,state]=event.split(': ')
  if (!events[action]) return event
  return state && !['approve','send','hire','interview'].includes(action) ? `${events[action]} · ${state}` : events[action]
}

export function CandidateActivity({row,data,scope,canOffer}:Props & {canOffer:boolean}) {
  const [now]=useState(()=>Date.now())
  const review=useReview(scope,data)
  const history=scope ? review.data?.history : [row.stage==='Talent'?'Talent':'Applied',
    ...row.interviews.map(i=>i.cancelled?'cancel_interview':'interview'),...(row.offer?[`offer: ${row.offer.state}`]:[]),
    ...(!['Talent','Applied','Offer','Interview'].includes(row.stage)?[`stage: ${row.stage}`]:[])]
  const next=followUp(row,data,now)
  return <section className="space-y-4 text-sm">
    <h2 className="text-base font-semibold">Activity summary</h2>
    <div className="flex flex-wrap gap-x-8 gap-y-3 rounded-lg bg-muted/60 p-4">
      <div><p className="text-xs text-muted-foreground">Interviews</p><p className="font-medium">{row.interviews.filter(i=>!i.cancelled).length}</p></div>
      {canOffer && <div><p className="text-xs text-muted-foreground">Latest offer</p><p className="font-medium">{row.offer?.state??'None'}</p></div>}
      {next!=='—' && (canOffer || row.stage!=='Offer') && <div><p className="text-xs text-muted-foreground">Next step</p><p className="font-medium">{next}</p></div>}
    </div>
    {review.error ? <p role="alert">Activity unavailable.</p> : !history ? <Pending label="Loading activity"><ActivityShape/></Pending> : <>
      <ol aria-label="Application history" className="ml-1 space-y-3 border-l pl-4">
        {history.slice().reverse().map((event,index)=><li className="relative" key={index}>
          <span className="absolute -left-5 top-1.5 size-2 rounded-full bg-foreground/50"/>{eventTitle(event)}
        </li>)}
      </ol>
      {!history.length && <p className="text-muted-foreground">No activity recorded yet.</p>}
      {!!review.data?.feedback.length && <section className="space-y-2">
        <h3 className="font-medium">Interview feedback</h3>
        {review.data.feedback.map((note,i)=><p className="whitespace-pre-wrap" key={i}>{note}</p>)}
      </section>}
    </>}
  </section>
}

function OfferHistory({versions,today}:{versions:NonNullable<ReviewData['versions']>;today:string}) {
  if (!versions.length) return <p className="text-sm text-muted-foreground">No offers for this application yet.</p>
  return <ol aria-label="Offer history" className="space-y-3">
    {versions.map((offer,i)=>{
      const expired=['Draft','Approved','Sent'].includes(offer.state) && offer.expires<today
      return <li key={i} className="space-y-2 rounded-lg border p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">{offer.rate} {offer.currency} / {offer.unit}</p>
          <Status label={expired?'Expired':offer.state}/>
        </div>
        <p className="text-muted-foreground">Starts {offer.starts} · Expires {offer.expires}</p>
      </li>
    })}
  </ol>
}

export function CandidateDocuments({kind,scope,row,data}:Props & {kind:'CVs'|'Offers'}) {
  const review=useReview(scope,data)
  const versions=review.data?.versions??(row.offer?[row.offer]:[])
  const resume=scope ? review.data?.resume : 'Sample resume · Experience in customer operations.'
  const Icon=kind==='CVs'?FileText:Briefcase
  return <section className="min-w-0 space-y-4">
    <h2 className="font-semibold">{kind==='CVs'?'Submitted CVs':'Offer history'}</h2>
    {data.submissions.length>1 && <nav className="flex flex-wrap gap-2" aria-label={`Choose application for ${kind}`}>
      {data.submissions.map(s=><Link key={s.id} prefetch={false}
        href={`${candidateHref(row.candidate,s.id)}&tab=${kind.toLowerCase()}`}
        className="rounded-md border px-3 py-2 text-sm hover:bg-accent aria-[current=page]:bg-muted aria-[current=page]:font-medium"
        aria-current={s.id===row.id?'page':undefined}>
        {openingName(s,data)} · {s.created.slice(0,10)}
      </Link>)}
    </nav>}
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Icon className="size-4 text-muted-foreground"/>
      <h3 className="font-medium">{openingName(row,data)} · {row.created.slice(0,10)}</h3>
    </div>
    {review.error ? <p role="alert">{kind} unavailable.</p> : scope && (!review.data || review.isValidating) ?
      <ListSkeleton label={`Loading ${kind}`}/> : kind==='Offers' ? <OfferHistory versions={versions} today={data.today}/> :
      <article className="max-w-3xl whitespace-pre-wrap rounded-lg border p-5 text-sm leading-relaxed">{resume || 'No CV submitted.'}</article>}
  </section>
}