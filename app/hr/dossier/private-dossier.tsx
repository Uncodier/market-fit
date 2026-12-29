'use client'

import { getDemoSiteId } from '@/lib/demo-utils'
import { useLayoutEffect, useRef, useState } from 'react'
import { useSite } from '@/app/context/SiteContext'
import { DossierSkeleton } from '../people-skeletons'
import { Button } from '@/app/components/ui/button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SectionCard, SectionCardHeader, SectionCardContent } from '@/app/components/ui/section-card'
import { Alert, AlertDescription } from '@/app/components/ui/alert'
import { Badge } from '@/app/components/ui/badge'
import { Shield, ChevronLeft } from '@/app/components/ui/icons'
import { openDossier } from './actions'
import { type Dossier, type Scope, scope as scopeSchema } from './contract'
import { DefineForm, DocumentForm, FieldForm } from './dossier-forms'
import { DocumentTable } from './document-table'

export function DossierPanel({ scope, documentsFirst = false }: { scope: Scope; documentsFirst?: boolean }) {
  const { t, locale } = useLocalization()
  const text = (key: string) => t(`workforce.dossier.${key}`)
  const [data, setData] = useState<Dossier | null>(null), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false), ticket = useRef(0), locked = useRef(false)
  function close() { ticket.current++; locked.current=false; setData(null); setNotice(''); setBusy(false) }
  useLayoutEffect(() => {
    const invalidate = () => { ticket.current += 1 }
    const hide = () => { if (document.hidden) close() }
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', close)
    return () => { invalidate(); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', close) }
  }, [])
  async function run(mutate?: () => Promise<boolean>) {
    if (locked.current) return false
    locked.current=true
    const nextTicket = ++ticket.current; setBusy(true); setNotice('')
    let saved = false
    try {
      if (mutate) { saved = await mutate(); if (!saved) throw new Error() }
      if (nextTicket !== ticket.current) return false
      const next = await openDossier(scope)
      if (nextTicket !== ticket.current) return false
      if (!next) throw new Error()
      setData(next); setNotice(saved ? 'saved' : ''); return true
    } catch {
      if (nextTicket === ticket.current) { setData(null); setNotice(saved ? 'reload' : mutate ? 'retry' : 'denied') }
      return false
    } finally { if (nextTicket === ticket.current) { locked.current=false; setBusy(false) } }
  }
  const can = (cap: string) => data?.capabilities.includes(cap)
  const displayValue=(value:Dossier['fields'][number]['value']) => value===null?text('notSet'): typeof value==='boolean'?text(value?'yes':'no'):String(value)
  const documents = data && (documentsFirst || can('read_documents') || can('write_documents')) &&
    <SectionCard><SectionCardHeader title={text('documents')} className="flex-wrap items-center"
      actions={can('write_documents') && <DocumentForm scope={scope} run={run} busy={busy}/>} />
    <SectionCardContent className="space-y-3 empty:hidden">
      {documentsFirst && !can('write_documents') && <p className="text-sm text-muted-foreground">{t('workforce.employee.documentWriteDenied')}</p>}
      {can('read_documents') && <DocumentTable documents={data.documents} scope={scope} />}
    </SectionCardContent></SectionCard>
  return <div className="space-y-4">
    {notice && <Alert variant={notice==='saved'?'default':'destructive'}><AlertDescription>{text(notice)}</AlertDescription></Alert>}
    {!data && busy ? <DossierSkeleton opening label={text('working')}/> : !data ? <SectionCard><SectionCardHeader title={text(documentsFirst?'documents':'title')} description={text('privacy')} />
      <SectionCardContent><Button disabled={busy} onClick={()=>void run()}><Shield className="size-4"/>{documentsFirst ? t('workforce.employee.openDocuments') : text('open')}</Button></SectionCardContent></SectionCard> : <>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">{data.name}</h2><Button variant="outline" size="sm" onClick={close}>{text('close')}</Button></div>
      <fieldset disabled={busy} aria-busy={busy} className="grid min-w-0 gap-4">
        {documentsFirst && documents}
        {(can('read_fields') || can('write_fields') || can('define_fields')) && <SectionCard><SectionCardHeader title={text('fields')}/><SectionCardContent>
          {!data.fields.length && <p className="text-sm text-muted-foreground">{text('noFields')}</p>}
          {data.fields.map(f=><article key={f.id} className="space-y-2 border-t pt-3"><div className="flex items-center gap-2"><h3 className="font-medium">{f.label}</h3><Badge variant="secondary">{text(f.kind)}</Badge></div><p className="text-sm text-muted-foreground">{f.purpose}</p>
            {can('read_fields') && !can('write_fields') && <p className="whitespace-pre-wrap break-words text-sm">{displayValue(f.value)}</p>}
            {can('write_fields') && <FieldForm display={can('read_fields')?displayValue(f.value):undefined} field={f} scope={scope} run={run} busy={busy}/>}</article>)}
          {can('define_fields') && <DefineForm scope={scope} run={run} busy={busy}/>}</SectionCardContent></SectionCard>}
        {!documentsFirst && documents}
        {can('read_audit') && <SectionCard><SectionCardHeader title={text('audit')} description={text('auditHelp')}/><SectionCardContent><ol className="divide-y">{data.events.map(a=><li key={a.id} className="break-words py-2 text-sm"><time>{new Date(a.happened_at).toLocaleString(locale)}</time> · {a.event.replaceAll('_',' ')}<div className="text-xs text-muted-foreground">{text('actor')}: {a.actor_id}{a.target_id && ` · ${a.target_id}`}</div></li>)}</ol></SectionCardContent></SectionCard>}
      </fieldset></>}
  </div>
}
export function PrivateDossier({ employee }: { employee: string }) {
  const {t}=useLocalization()
  const { currentSite, requestScope, isLoading, error, workspaceAccessLost } = useSite()
  const parsed = scopeSchema.safeParse({ employee, site: currentSite?.id, actor: requestScope?.actorId })
  return <main className="min-w-0"><h1 className="sr-only">{t('workforce.dossier.title')}</h1><nav className="flex h-[var(--workspace-header-height)] items-center border-b bg-card px-4 md:px-8"><NavigationLink className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" href="/organization-chart?tab=pending"><ChevronLeft className="size-4"/>{t('layout.sidebar.organizationChart')}</NavigationLink></nav>
    <div className="mx-auto max-w-4xl p-4 md:p-8">{getDemoSiteId() || error || workspaceAccessLost ? <p role="alert">{t('workforce.dossier.denied')}</p> : !isLoading && parsed.success && requestScope?.siteId === currentSite?.id ? <DossierPanel key={`${parsed.data.actor}:${parsed.data.site}:${employee}`} scope={parsed.data}/> : isLoading ? <DossierSkeleton label={t('workforce.dossier.working')}/> : <p role="status" className="text-sm text-muted-foreground">{t('workforce.dossier.choose')}</p>}</div>
  </main>
}
