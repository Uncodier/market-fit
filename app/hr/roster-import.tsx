'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { importRoster, preflightRoster } from './people-actions'
import { ListSkeleton } from './people-skeletons'
import { csvLimit, previewCsv } from './csv-preview'
import type { Branch, RosterRow, Scope } from './people-contract'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SectionCard, SectionCardHeader, SectionCardContent } from '@/app/components/ui/section-card'


type Status = Awaited<ReturnType<typeof preflightRoster>>[number]
export function RosterImport({ scope,branches,refresh }: { scope:Scope; branches:Branch[]; refresh:()=>Promise<unknown> }) {
  const {t}=useLocalization()
  const [raw,setRaw] = useState(''), [rows,setRows] = useState<{row:RosterRow;status:Status}[]>([])
  const [note,setNote] = useState(''), [busy,setBusy] = useState(false)
  const locked=useRef(false), mounted=useRef(false)
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const ready = rows.filter(r=>r.status==='new')
  async function preview(input:string|File) {
    if(locked.current)return
    locked.current=true;setRows([]); setNote(''); setBusy(true)
    try {
      let source:string
      if(typeof input==='string')source=input
      else {try{ source=await input.text();if(!mounted.current)return;setRaw(source) }catch{setNote(t('workforce.hr.roster.readError'));return}}
      const parsed=previewCsv(source)
      const statuses=await preflightRoster(scope,parsed)
      if(!mounted.current)return
      setRows(parsed.map((row,i)=>({row,status:statuses[i]})))
    } catch(e) {
      const message = e instanceof Error ? e.message : ''
      const row = /^Data row (\d+):/.exec(message)?.[1]
      const errors:Record<string,string> = {
        'CSV exceeds 64 KB.':'tooLarge', 'Invalid CSV quoting or delimiter.':'invalid',
        'Expected columns: display_name,email,location_id.':'headers', 'Preview 1 to 50 employees at a time.':'limit',
      }
      setNote(row ? t(message.endsWith('duplicate email.')?'workforce.hr.roster.rowDuplicate':'workforce.hr.roster.rowInvalid',{row}) : t(`workforce.hr.roster.${errors[message]||'verifyFailed'}`))
    }
    finally {locked.current=false;setBusy(false)}
  }
  async function confirm() {
    if(locked.current || !ready.length) return
    locked.current=true
    setBusy(true);setNote(t('workforce.hr.roster.importing'))
    try {
      const statuses=await importRoster(scope,ready.map(r=>r.row))
      if(!mounted.current)return
      let index=0
      setRows(rows.map(r=>r.status==='new'?{...r,status:statuses[index++]}:r))
      setNote(t('workforce.hr.roster.result',{count:statuses.filter(s=>s==='created').length}))
      await refresh()
    } catch {setRows([]);setNote(t('workforce.hr.roster.failed'))}
    finally {locked.current=false;setBusy(false)}
  }
  return <SectionCard><SectionCardHeader title={t('workforce.hr.roster.title')} description={t('workforce.hr.roster.hint')}/><SectionCardContent>
    <fieldset disabled={busy} className="grid gap-2"><label>{t('workforce.hr.roster.upload')}<Input type="file" accept=".csv,text/csv" onChange={async e=>{
      const file=e.target.files?.[0]; setRows([]);setRaw('');setNote(''); if(!file)return
      if(file.size>csvLimit){setNote(t('workforce.hr.roster.tooLarge'));return}
      await preview(file)
    }}/></label>
    <label>{t('workforce.hr.roster.paste')}<Textarea maxLength={csvLimit} value={raw} placeholder={'display_name,email,location_id\nAlex Jones,alex@example.org,'} onChange={e=>{setRaw(e.target.value);setRows([]);setNote('')}}/></label>
    <Button variant="outline" disabled={!raw} onClick={()=>preview(raw)}>{t('workforce.hr.roster.preview')}</Button>
    {busy&&!rows.length&&<ListSkeleton label={t('workforce.hr.loading')}/>}
    {rows.length>0 && <ol className="list-decimal pl-6">{rows.map(({row:r,status},i)=><li key={i}>{r.name} · {r.email||t('workforce.hr.roster.noEmail')} · {branches.find(b=>b.id===r.branch)?.name||r.branch||t('workforce.hr.unassigned')} · {t(`workforce.hr.roster.${status}`)}</li>)}</ol>}
    {ready.length>0 && <Button onClick={confirm}>{t('workforce.hr.roster.confirm',{count:ready.length})}</Button>}</fieldset>{note && <p role="status">{note}</p>}
  </SectionCardContent></SectionCard>
}
