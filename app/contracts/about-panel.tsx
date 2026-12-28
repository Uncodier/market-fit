'use client'

import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Calendar, Clock, DollarSign, FileText, Hash, PenTool, User } from '@/app/components/ui/icons'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { PropertyRow } from '@/app/leads/components/PropertyRow'
import { amount, type ContractDetail, type Source } from './model'
import { Revisions } from './revisions'
import { manage } from './signing/manage'
import { Read } from './workspace'

export function ContractAbout({ row }: { row: ContractDetail }) {
  const signed = row.progress?.signed ?? row.signedCount
  const required = row.progress?.required ?? row.recipients.length
  return <aside aria-label="About this contract" className="w-full min-w-0 shrink-0 border-border/50 pt-5 max-lg:mt-5 max-lg:border-t lg:w-[340px] lg:border-l lg:pl-8 xl:w-[380px]">
    <div className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
      <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">About</h2>
      <Tabs defaultValue="info" className="w-full min-w-0">
        <TabsList aria-label="Contract information" className="mb-3 h-8 w-full justify-start overflow-x-auto rounded-full bg-muted/30 p-0.5">
          <TabsTrigger value="info" className="h-7 rounded-full px-3 text-xs font-medium">Info</TabsTrigger>
          <TabsTrigger value="links" className="h-7 rounded-full px-3 text-xs font-medium">Linked records</TabsTrigger>
        </TabsList>
        <TabsContent value="info" className="mt-0 min-w-0">
          <PropertyRow icon={<User/>} label="Customer" value={row.customer}/>
          <PropertyRow icon={<DollarSign/>} label="Terms" value={amount(row.terms)}/>
          <PropertyRow icon={<PenTool/>} label="Signatures" value={signed == null ? 'Not invited' : `${signed} of ${required}`}/>
          <PropertyRow icon={<Calendar/>} label="Renewal notice" value={row.renewal || 'Not set'}/>
          {row.progress && <PropertyRow icon={<Clock/>} label="Invite expiry" value={new Date(row.progress.expires).toLocaleDateString()}/>}
          {row.progress && <PropertyRow icon={<FileText/>} label="Activation" value={row.progress.activation}/>}
          <PropertyRow icon={<Hash/>} label="Contract ID" value={row.id} multiline className="[overflow-wrap:anywhere]"/>
        </TabsContent>
        <TabsContent value="links" className="mt-0 space-y-3 text-sm">
          <NavigationLink className="block break-words hover:underline" href={`/leads/${row.lead_id}`}>Customer · {row.customer}</NavigationLink>
          {row.quotation_id && <NavigationLink className="block hover:underline" href={`/quotations/${row.quotation_id}`}>View quotation</NavigationLink>}
          {row.deal_id && <NavigationLink className="block hover:underline" href={`/deals/${row.deal_id}`}>View deal</NavigationLink>}
          {row.subscription_id && <NavigationLink className="block hover:underline" href={`/subscriptions/${row.subscription_id}`}>View subscription</NavigationLink>}
        </TabsContent>
      </Tabs>
    </div>
  </aside>
}

export function ContractOverview({ row, source }: { row: ContractDetail; source:Source }) {
  const signed = row.progress?.signed ?? row.signedCount
  const total = row.progress?.required ?? row.recipients.length
  return <section className="space-y-5">
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Signature progress</h2>
        <span className="text-sm text-muted-foreground">{signed == null ? 'Not invited' : `${signed} of ${total} signatures`}</span>
      </div>
      <progress aria-label="Signatures collected" className="block h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-emerald-500" max={total || 1} value={signed ?? 0}/>
    </div>
    <div className="space-y-2 border-t border-border/50 pt-5">
      <h2 className="text-base font-semibold">Agreement</h2>
      <p className="line-clamp-5 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{row.body || 'Empty draft'}</p>
    </div>
    <div className="space-y-3 border-t border-border/50 pt-5">
      <h2 className="text-base font-semibold">Activity</h2>
      {!source.demo && row.progress && <Read key={`${row.id}:${row.revision}`} load={()=>manage(source,{id:row.id,revision:row.revision,op:'status'})}>
        {({envelope})=><ol className="max-h-72 space-y-3 overflow-y-auto text-sm">{envelope?.events?.map((event,i)=>{
          const party=envelope.parties.find(p=>p.position===event.party)
          return <li key={i} className="flex items-start gap-3">
            <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground"/>
            <span className="min-w-0 [overflow-wrap:anywhere]"><span className="capitalize">{event.event.replaceAll('_',' ')}</span>
              {party && ` · ${party.name}`}{event.note && <span className="block text-xs text-muted-foreground">{event.note}</span>}</span>
            <time className="ml-auto text-right text-xs text-muted-foreground" dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
          </li>
        })}</ol>}
      </Read>}
      {row.versions.map(v=><div key={v.revision} className="flex items-center gap-3 text-sm">
        <FileText className="size-4 shrink-0 text-muted-foreground"/>
        <span>Revision {v.revision} · {v.status}</span>
        <time className="ml-auto shrink-0 text-xs text-muted-foreground" dateTime={v.created_at}>{new Date(v.created_at).toLocaleDateString()}</time>
      </div>)}
      {!source.demo && <Revisions row={row} source={source}/>}
    </div>
  </section>
}