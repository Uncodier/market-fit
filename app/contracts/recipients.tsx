'use client'

import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Button } from '@/app/components/ui/button'
import { DocumentListHead, DocumentListRow, EntityAvatar, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import type { ContractDetail, Source } from './model'
import { recipientDirectory } from './signing/manage'
import type { Directory, Envelope } from './signing/schema'
import { Read } from './workspace'

type Lead = Directory['leads'][number]
type Supplier = Directory['suppliers'][number]

function Contact({record,label}:{record:Lead|Supplier;label:string}) {
  const supplier='contact' in record
  const details=supplier ? [record.contact,record.role,record.primary && 'Primary contact',record.phone]
    : [record.position,record.email,record.personal_email,record.phone]
  return <div className="space-y-1">
    <div className="flex flex-wrap items-baseline gap-x-2">
      <NavigationLink className="font-medium hover:underline" href={`/${supplier?'suppliers':'leads'}/${record.id}`}>
        {label} · {record.name}
      </NavigationLink>
      {record.status && <span className="text-xs capitalize text-muted-foreground">{record.status.replaceAll('_',' ')}</span>}
    </div>
    {record.company && <NavigationLink className="block hover:underline" href={`/companies/${record.company.id}`}>Company · {record.company.name}</NavigationLink>}
    <p className="text-xs leading-relaxed text-muted-foreground">{details.filter(Boolean).join(' · ')}</p>
  </div>
}

function state(envelope:Envelope, party:Envelope['parties'][number]) {
  if (party.accepted) return party.role==='approver' ? 'Approved' : 'Signed'
  const stopped=envelope.events?.find(e=>e.party===party.position && ['declined','changes'].includes(e.event))
  if (stopped) return stopped.event==='changes' ? 'Changes requested' : 'Declined'
  if (['declined','changes','expired','voided'].includes(envelope.state)) return 'Closed'
  if (party.role==='viewer' || party.role==='copy') return 'No signature required'
  return party.eligible ? 'Pending' : 'Waiting for turn'
}

function Employee({person}:{person:Directory['employees'][number]}) {
  const {id,display_name,employee_number,employment_active,job_title,department,branch_name,manager_name}=person
  return <div className="space-y-1">
    <NavigationLink className="font-medium hover:underline" href={`/employee/${id}`}>Employee · {display_name}</NavigationLink>
    <p className="text-xs text-muted-foreground">{[employee_number,employment_active?'Active':'Terminated'].filter(Boolean).join(' · ')}</p>
    <p>{[job_title,department,branch_name].filter(Boolean).join(' · ')}</p>
    {manager_name && <p className="text-xs text-muted-foreground">Manager · {manager_name}</p>}
  </div>
}

type TableProps={row:ContractDetail;directory:Directory;demo?:boolean;remind?:(position:number)=>void}

export function RecipientTable({row,directory,demo=false,remind}:TableProps) {
  const {envelope,leads,suppliers,employees}=directory
  const customer=leads.find(l=>l.id===row.lead_id)
  const matches=(email?:string|null)=>email?.trim().toLowerCase()
  const linked=customer && envelope?.parties.some(p=>[customer.email,customer.personal_email].some(value=>matches(value)===matches(p.email)))
  return <section className="space-y-4 [overflow-wrap:anywhere]">
    <h2 className="text-base font-semibold">Recipients · {row.recipients.length}</h2>
    {customer && !linked && !demo && <Contact record={customer} label="Contract lead"/>}
    {!row.recipients.length ? <p>No recipients yet.</p> : <div className={documentListShellClassName()}>
      <Table aria-label="Contract recipients" className="max-xl:block">
        <TableHeader className="max-xl:sr-only"><TableRow>
          <DocumentListHead>Recipient</DocumentListHead>{!remind && <DocumentListHead>Linked profiles</DocumentListHead>}
          <DocumentListHead className="w-[29%]">Status & delivery</DocumentListHead>
        </TableRow></TableHeader>
        <TableBody className="max-xl:block">{row.recipients.map((name,i)=>{
      const party=envelope?.parties.find(p=>p.position===i+1)
      const email=matches(party?.email)
      const sample=demo && row.status!=='draft'
      const accepted=party?.accepted || (sample && i<(row.signedCount ?? 0) ? row.updated_at : null)
      const status=party && envelope ? state(envelope,party) : sample ? accepted?'Signed':'Pending' : row.progress?'Unavailable':'Not invited'
      const contacts=leads.filter(l=>demo ? i===0 : email && [l.email,l.personal_email].some(value=>matches(value)===email))
      const providers=suppliers.filter(s=>email && matches(s.email)===email)
      const staff=employees.filter(e=>e.position===i+1)
      const tone=accepted?'completed':status==='Not invited'?'draft':['Closed','Declined','Changes requested'].includes(status)?'cancelled':'pending'
      return <DocumentListRow key={i} className="cursor-default max-xl:block max-xl:p-4">
        <TableCell className="p-4 align-top max-xl:block max-xl:p-0">
          <div className="flex items-start gap-3">
            <EntityAvatar name={name} className="size-9 text-sm"/>
            <div className="min-w-0 flex-1">
              <h3 className="font-medium">{i+1}. {name}</h3>
              <p className="text-xs capitalize text-muted-foreground">{party?.role || (sample?'Signer':'Recipient')}{envelope?.plan.payer===i+1 && ' · Payer'}</p>
              {party && <p className="mt-1 text-xs">{party.email}</p>}
            </div>
          </div>
        </TableCell>
        {!remind && <TableCell className="space-y-3 p-4 align-top max-xl:block max-xl:p-0 max-xl:pt-3">
          {!contacts.length && !providers.length && !staff.length && <span className="text-xs text-muted-foreground">No linked profile</span>}
          {contacts.map(l=><Contact key={l.id} record={l} label={l.id===row.lead_id?'Contract lead':'Lead'}/>)}
          {staff.map(e=><Employee key={e.id} person={e}/>)}
          {providers.map((s,index)=><Contact key={`${s.id}:${index}`} record={s} label="Supplier"/>)}
        </TableCell>}
        <TableCell className="space-y-1 p-4 align-top text-xs text-muted-foreground max-xl:block max-xl:p-0 max-xl:pt-3">
          <StatusDot status={tone} label={status}/>
          {accepted && <time className="block" dateTime={accepted}>{new Date(accepted).toLocaleString()}</time>}
          {party?.delivery && <p>Delivery · {party.delivery}</p>}
          {envelope && !accepted && party?.eligible && envelope.state!=='signed' && <p>Expires · {new Date(envelope.expires).toLocaleString()}</p>}
          {remind && party?.eligible && <Button variant="outline" size="sm" className="h-auto max-w-full whitespace-normal"
            onClick={()=>remind(party.position)}>Send fresh link</Button>}
        </TableCell>
      </DocumentListRow>
    })}</TableBody>
      </Table>
    </div>}
  </section>
}

export function Recipients({source,row}:{source:Source;row:ContractDetail}) {
  if (source.demo) return <RecipientTable row={row} demo directory={{leads:row.sampleLead?[row.sampleLead]:[],
    employees:row.sampleEmployee?[row.sampleEmployee]:[],suppliers:[],envelope:null}}/>
  return <Read key={`${row.id}:${row.revision}`} load={()=>recipientDirectory(source,{id:row.id,revision:row.revision})}>
    {directory=><RecipientTable row={row} directory={directory}/>}
  </Read>
}