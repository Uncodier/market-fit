'use client'

import { useState } from 'react'
import { z } from 'zod'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { FileText, Mail, MoreHorizontal, Plus, Send, User } from '@/app/components/ui/icons'
import { openingName } from './collections'
import type { Application, CandidateWorkspace, Save } from './model'

type Props = {
  row:Application; data:CandidateWorkspace; busy:boolean; preview:boolean; canOffer:boolean
  onView:(view:string)=>void; add?:()=>void; save:Save; failed:boolean
}

function emailLink(email:string,subject:string,body?:string) {
  const address=encodeURIComponent(email).replace('%40','@')
  const title=encodeURIComponent(subject.replace(/[\r\n]+/g,' '))
  return `mailto:${address}?subject=${title}${body ? `&body=${encodeURIComponent(body)}` : ''}`
}

export function CandidateActions({row,data,busy,preview,canOffer,onView,add,save,failed}:Props) {
  const [sending,setSending]=useState(false)
  const {stage,offer,email,id,version}=row
  const active=['Applied','Screening','Interview'].includes(stage)
  const job=data.jobs.find(j=>j.id===row.job)
  const title=openingName(row,data)
  const contactable=!row.erased && (active || stage==='Offer' || row.consent) && z.string().email().safeParse(email).success
  const eligible=canOffer && !row.erased && job?.active && ['Open','Paused','Internal'].includes(job.state)
  const approved=!!eligible && stage==='Offer' && offer?.state==='Approved' && offer.expires>=data.today
  const draft=eligible && stage==='Offer' && offer?.state==='Draft'
  return <div className="flex flex-shrink-0 flex-wrap items-center gap-1">
    {contactable && !preview && !busy ? <Button asChild variant="ghost" size="sm" className="h-8">
      <a href={emailLink(email,row.job?`Your application for ${title}`:'Your talent pool submission')}>
        <Mail className="mr-1.5 h-3.5 w-3.5"/>Contact
      </a>
    </Button> : <Button disabled variant="ghost" size="sm" className="h-8"><Mail className="mr-1.5 h-3.5 w-3.5"/>Contact</Button>}
    {eligible && (active || draft || approved) && <Button variant="ghost" size="sm" className="h-8" disabled={busy || (approved && (preview || !contactable))}
      onClick={()=>approved?setSending(true):onView('Offers')}>
      <Send className="mr-1.5 h-3.5 w-3.5"/>{draft?'Review offer':approved?'Send offer':'Prepare offer'}
    </Button>}
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0" title="Options" disabled={busy}>
          <span className="sr-only">Open menu</span><MoreHorizontal className="h-4 w-4"/>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={()=>document.getElementById('candidate-details-aside')?.scrollIntoView({behavior:'smooth',block:'start'})}>
          <User className="mr-2 h-4 w-4"/>View details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={()=>onView('CVs')}><FileText className="mr-2 h-4 w-4"/>View CVs</DropdownMenuItem>
        {add && <DropdownMenuItem onSelect={add}><Plus className="mr-2 h-4 w-4"/>Record another application</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {approved && offer && contactable && !preview && <Dialog open={sending} onOpenChange={open=>{if (!busy) setSending(open)}}>
      <DialogContent busy={busy} className="gap-4 p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send offer</DialogTitle>
          <DialogDescription>{row.name} · {title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1 rounded-lg bg-muted p-4 text-sm">
          <p className="break-all">{email}</p>
          <p className="font-medium">{offer.rate} {offer.currency} / {offer.unit}</p>
          <p>Starts {offer.starts} · Expires {offer.expires}</p>
        </div>
        <p className="text-sm text-muted-foreground">Send the offer in your email app, then confirm it here. Opening a draft does not send it.</p>
        {!busy && <Button asChild variant="outline">
          <a href={emailLink(email,`Job offer: ${title}`,
            `Hello ${row.name},\r\n\r\nWe are pleased to offer you the position of ${title}.\r\n\r\nRate: ${offer.rate} ${offer.currency} / ${offer.unit}\r\nStart date: ${offer.starts}\r\n\r\nPlease reply by ${offer.expires} to let us know your decision.`)}>
            Open email draft
          </a>
        </Button>}
        {failed && <p role="alert">Send status not confirmed. Refresh before retrying.</p>}
        <Button disabled={busy} onClick={()=>void save({action:'send',id,version,offer:offer.id})}>Mark as sent externally</Button>
      </DialogContent>
    </Dialog>}
  </div>
}