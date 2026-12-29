'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SWRConfig } from 'swr'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { Button } from '@/app/components/ui/button'
import { ChevronLeft, ChevronRight } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { PeopleRouteSkeleton } from './people-skeletons'
import { PeopleSidebar } from './people-toolbar'
import { scopeSchema, pageSize } from './people-contract'
import type { PeopleSource } from './demo-people'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { getDemoSiteId } from '@/lib/demo-utils'

export function PeopleWorkspace({ children }: { children:(source:PeopleSource)=>ReactNode }) {
  const { t } = useLocalization()
  const [collapsed,setCollapsed]=useState(false)
  const { currentSite,requestScope,isLoading,error,workspaceAccessLost,refreshSites } = useSite()
  const access = useScreenAccess()
  const scope = scopeSchema.safeParse({ site:currentSite?.id,actor:requestScope?.actorId })
  const ready = access.isReady && !isLoading
  const demoId = getDemoSiteId()
  const demo = demoId && demoId === currentSite?.id ? getWorkforceDemo(demoId) : null
  const allowed = !demoId && ready && scope.success && requestScope?.siteId===scope.data.site && access.isSiteAdmin && access.canAccessNavKey('organizationChart')
  const source: PeopleSource | null = demo ? { demo } : allowed && scope.success ? { scope:scope.data } : null
  if (workspaceAccessLost || (!demo && access.screenScopeStatus==='denied') || (!isLoading && !currentSite && !error)) {
    return <main role="alert" className="p-6 text-sm">{t('workforce.people.denied')}</main>
  }
  if (error || (!demo && access.screenScopeStatus==='unavailable')) return <main className="space-y-3 p-6 text-sm">
    <p role="alert">{t('workforce.hr.unavailable')}</p><Button variant="outline" onClick={()=>{if(error)void refreshSites();else access.retryScreenScope()}}>{t('common.retry')}</Button>
  </main>
  if (isLoading || (!demo && !ready)) return <PeopleRouteSkeleton chart label={t('workforce.people.checking')}/>
  return <main className="workspace-collection flex min-w-0 flex-col md:flex-row">
    <div className="flex min-w-0 flex-1 flex-col">
      <h1 className="sr-only">{t('layout.sidebar.organizationChart')}</h1>
      {!source ? <p role="alert" className="p-6 text-sm text-muted-foreground">{t('workforce.people.denied')}</p> :
        <SWRConfig key={source.demo?.siteId ?? `${source.scope?.actor}:${source.scope?.site}`} value={{ provider:()=>new Map(), shouldRetryOnError:false }}>
          <PeopleSidebar.Provider value={{collapsed,toggle:()=>setCollapsed(value=>!value)}}>{children(source)}</PeopleSidebar.Provider>
        </SWRConfig>}
    </div>
  </main>
}
export function Pages({ offset,more,go,size=pageSize,alwaysShow=false }: { offset:number; more:boolean; go:(n:number)=>void; size?:number; alwaysShow?:boolean }) {
  const { t } = useLocalization()
  if(!alwaysShow && !offset && !more) return null
  return <nav aria-label={t('workforce.people.pagination')} className="flex flex-wrap items-center justify-end gap-2 py-3 text-xs text-muted-foreground">
    <Button size="sm" variant="outline" disabled={!offset} onClick={()=>go(offset-size)}><ChevronLeft className="h-3.5 w-3.5"/>{t('workforce.people.previous')}</Button>
    <span aria-live="polite">{t('workforce.people.page',{page:1+offset/size})}</span>
    <Button size="sm" variant="outline" disabled={!more} onClick={()=>go(offset+size)}>{t('workforce.people.next')}<ChevronRight className="h-3.5 w-3.5"/></Button>
  </nav>
}
export function useSave(refresh:()=>Promise<unknown>, onBusyChange?:(busy:boolean)=>void) {
  const { t } = useLocalization()
  const [busy,setBusy] = useState(false), [messageKey,setMessage] = useState('')
  const locked = useRef(false), mounted = useRef(false)
  useLayoutEffect(()=>{ mounted.current=true; return ()=>{mounted.current=false} },[])
  async function run(action:()=>Promise<unknown>) {
    if (locked.current || !mounted.current) return
    locked.current=true; setBusy(true); onBusyChange?.(true); setMessage('')
    try {
      await action()
      if (!mounted.current) return
      await refresh()
      if (mounted.current) setMessage('workforce.people.saved')
    } catch { if (mounted.current) setMessage('workforce.people.saveFailed') }
    finally { locked.current=false; if (mounted.current) {setBusy(false);onBusyChange?.(false)} }
  }
  return { busy,message:messageKey?t(messageKey):'',run }
}
export const selectStyle = 'w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm'
export function field(f:FormData,key:string) { return String(f.get(key)??'').trim() }
