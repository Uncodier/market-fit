'use client'

import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Badge } from '@/app/components/ui/badge'
import { ArrowLeft, ArrowRight, Download, Eye } from '@/app/components/ui/icons'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { PaperPreview } from '@/app/contracts/document'
import { consent } from '@/app/contracts/signing/schema'
import { goToField, RecipientFields } from './recipient-view'
import { SigningShell } from './signing-shell'
import { FieldGuide, FieldMarkers } from './preview-fields'
import type { PreviewData } from './preview-data'

export function RecipientPreview({data}:{data:PreviewData}) {
  const [index,setIndex]=useState(()=>data.signedCount<data.parties.length?data.signedCount:0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(false)
  const party=data.parties[index]
  const pending=party && index>=data.signedCount && data.status!=='signed' && ['signer','approver'].includes(party.role)
  const fields=pending?party.fields:[]
  const [active,setActive]=useState(-1)
  const [visited,setVisited]=useState<number[]>([])
  const next=fields.findIndex((_,i)=>!visited.includes(i))
  function jump(i:number) {
    const marker=window.document.getElementById(`preview-field-${i}`)
    if (!marker) return
    setActive(i)
    setVisited(previous=>previous.includes(i)?previous:[...previous,i])
    marker.focus({preventScroll:true})
    marker.scrollIntoView?.({block:'center',inline:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  function changeRecipient(i:number) {
    setIndex(i);setActive(-1);setVisited([])
  }
  async function download() {
    if (data.demo || busy) return
    setBusy(true);setError(false)
    try {
      const {writeRecordOutput}=await import('@/app/records/[id]/record-output')
      await writeRecordOutput('pdf',data.output)
    } catch {setError(true)} finally {setBusy(false)}
  }
  const preview=<aside className="border-b bg-card text-sm">
    <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-2 px-4 py-2 lg:px-8">
      <Button variant="ghost" size="sm" className="h-8 px-2" asChild>
        <NavigationLink href={data.back} aria-label="Back to contract"><ArrowLeft className="size-4"/><span className="ml-2 hidden sm:inline">Back to contract</span></NavigationLink>
      </Button>
      <Badge variant="secondary" className="gap-1 capitalize"><Eye className="size-3.5"/>{data.status}</Badge>
      <span className="hidden text-xs text-muted-foreground sm:inline">Revision {data.revision} · Preview only</span>
      {data.parties.length>1 && <label className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
        <span className="hidden text-xs text-muted-foreground sm:inline">Preview as</span>
        <select aria-label="Preview as" className="h-9 min-w-0 max-w-full rounded-lg border bg-background px-2 text-sm sm:max-w-72" value={index} onChange={e=>changeRecipient(Number(e.target.value))}>
          {data.parties.map((p,i)=><option key={i} value={i}>{p.name} · {p.role}</option>)}
        </select>
      </label>}
    </div>
  </aside>
  const document=<PaperPreview row={{title:data.title,body:data.output.metadata[2],paper_size:data.output.paperSize,revision:data.revision}}
    actions={!data.demo && <ToolbarIconButton className="size-8" label="Download preview PDF" disabled={busy} onClick={download}><Download className="size-4"/></ToolbarIconButton>}
    content={data.output.metadata.slice(1)} sample={data.demo && data.signedCount ? {names:data.parties.map(p=>p.name),count:data.signedCount} : undefined}
    fieldHint={!!fields.length && <FieldMarkers fields={fields} active={active} jump={jump} name={party.name}/>}/>
  return <SigningShell title={data.title} recipient={party} document={document} preview={preview}
    action={pending && <Button size="sm" className="!min-w-0 px-5" onClick={()=>next<0?goToField('start'):jump(next)}>
      {next<0?'Review':visited.length?'Next':'Start'}<ArrowRight className="ml-2 size-4"/>
    </Button>}>
    {error && <p role="alert">Unable to generate the preview PDF.</p>}
    {!!fields.length && <FieldGuide fields={fields} active={active} visited={visited} jump={jump}/>}
    {party ? <RecipientFields key={index} row={{...party,consent,accepted:index<data.signedCount,final:data.status==='signed'}}/>
      : <p>No recipients assigned yet. Add a recipient to preview their fields.</p>}
    {!data.demo && <p className="text-xs text-muted-foreground">Draft layout only. Review the exact PDF in Review &amp; send before inviting recipients.</p>}
  </SigningShell>
}