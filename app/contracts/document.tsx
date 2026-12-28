'use client'

import type { ReactNode } from 'react'
import { DocumentViewer } from './document-viewer'
import { Button } from '@/app/components/ui/button'
import type { ContractDetail, Source } from './model'
import { paper } from './paper'
import { previewOutput } from './preview-output'
import { manage } from './signing/manage'
import { Read } from './workspace'

type Props={row:ContractDetail;source:Source;refresh:()=>void}

// Drafts and fictional samples have no archived PDF. Split long text into
// fixed sheets, reserving room for the title and sample signatures.
type PaperContent=Pick<ContractDetail,'title'|'body'|'revision'|'paper_size'>
function sheets(row:PaperContent,content:string[]) {
  const {height,width}=paper[row.paper_size ?? 'A4']
  const capacity=Math.floor((height/width-.19)/.032)
  const pages:string[][]=[[]]
  let remaining=capacity-7
  for (const text of content) {
    for (const paragraph of (text || 'Empty draft').replaceAll('\t','    ').split(/\r\n|[\r\n]/)) {
      const chars=Array.from(paragraph)
      let start=0
      do {
        if (remaining<1) {pages.push([]);remaining=capacity}
        let end=start,lines=1,used=0
        while (end<chars.length) {
          const advance=/[\x20-\x7e]/.test(chars[end]) ? 1 : 2
          if (used+advance>70) {
            if (lines===remaining) break
            lines++;used=0
          }
          used+=advance;end++
        }
        pages[pages.length-1].push(chars.slice(start,end).join(''))
        start=end;remaining-=lines+1
      } while (start<chars.length)
    }
  }
  return {pages,remaining}
}

type SampleSignatures={names:string[];count:number;date?:string}
type PreviewProps={row:PaperContent;content?:string[];sample?:SampleSignatures;actions?:ReactNode;fieldHint?:ReactNode}
export function PaperPreview({row,content,sample,actions,fieldHint}:PreviewProps) {
  const size=paper[row.paper_size ?? 'A4']
  const {pages,remaining}=sheets(row,content ?? [row.body])
  if (remaining<(sample?3+Math.ceil(sample.names.length/2)*6:0)+(fieldHint?7:0)) pages.push([])
  return <DocumentViewer format={row.paper_size ?? 'A4'} pages={pages.length} actions={actions}>
        {pages.map((page,index)=><article key={index} aria-label={`Page ${index+1}`} style={{aspectRatio:`${size.width} / ${size.height}`}}
          className="relative w-full bg-white px-[8cqw] pb-[10cqw] pt-[8cqw] text-[clamp(12px,2cqw,100px)] leading-[1.55] text-zinc-900 shadow-sm ring-1 ring-black/5 [overflow-wrap:anywhere]">
          {!index && <h2 className="mb-[3cqw] border-b border-zinc-200 pb-[2.5cqw] text-[clamp(17px,3.4cqw,110px)] font-semibold leading-tight">{row.title}</h2>}
          {page.map((text,i)=><p key={i} className={`mb-[1.8cqw] whitespace-pre-wrap ${/^\d+\.\s/.test(text)?'mt-[2.6cqw] font-semibold':''}`} dir="auto">{text || '\u00a0'}</p>)}
          {sample && index===pages.length-1 && <section className="border-t pt-[2cqw]">
            <h3 className="font-semibold">Signatures · Sample</h3>
            <div className="mt-[3cqw] grid grid-cols-2 gap-[5cqw]">{sample.names.map((name,i)=><div key={i} className="min-w-0">
              <p className="border-b pb-[1cqw] font-serif text-[3cqw] italic">{i<sample.count ? name : 'Pending'}</p>
              <p className="mt-[1cqw]">{name}</p>
              {i<sample.count && sample.date && <p>Signed · {sample.date}</p>}
            </div>)}</div>
          </section>}
          {index===pages.length-1 && fieldHint}
          <footer className="absolute inset-x-[8cqw] bottom-[3cqw] flex justify-between text-[max(10px,1.6cqw)] text-zinc-500">
            <span>Revision {row.revision}</span><span>{index+1} / {pages.length}</span>
          </footer>
        </article>)}
  </DocumentViewer>
}

export function ContractDocument({row,source,refresh}:Props) {
  if (source.demo || !row.progress) return <PaperPreview row={row} content={previewOutput(row).metadata.slice(1)}
    sample={source.demo && row.signedCount ? {names:row.recipients,count:row.signedCount,date:row.updated_at.slice(0,10)} : undefined}/>
  const {state,final}=row.progress
  const {id,revision}=row
  const partial=!final && (state==='waiting' || state==='signed')
  const url=`/api/contracts/document?${new URLSearchParams({site:source.site,actor:source.actor,id,revision:String(revision),op:final?'final':partial?'partial':'document'})}`
  const label=final?'Signed PDF and certificate':partial?'Signature preview':'Sent PDF'
  return <section className="space-y-3 text-sm">
    {(final || partial) && <Read key={`${id}:${revision}`} load={()=>manage(source,{id,revision,op:'status'})}>
      {({envelope})=><ul className="space-y-1">{envelope?.parties.filter(p=>p.role==='signer' && p.accepted).map(p=>
        <li key={p.position} className="[overflow-wrap:anywhere]">{p.position}. {p.name} · Signed {new Date(p.accepted!).toLocaleString()}</li>)}</ul>}
    </Read>}
    {partial && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
      <p role="status">{state==='signed'?'Signatures complete. Preparing the signed PDF and certificate.':'Signatures received so far · Not a final copy.'}</p>
      <Button size="sm" variant="outline" onClick={refresh}>Refresh status</Button>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{paper[row.paper_size ?? 'A4'].label}</span>
      <a href={url} target="_blank" rel="noreferrer" className="underline">Open {label.toLowerCase()}</a>
    </div>
    <iframe key={row.progress.signed} title={label} src={`${url}#view=FitH`} referrerPolicy="no-referrer" className="h-[76vh] min-h-96 w-full rounded-lg border"/>
  </section>
}