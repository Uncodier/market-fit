'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { ContractPanelSkeleton, ContractsSkeleton } from './skeletons'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { Button } from '@/app/components/ui/button'
import { getDemoSiteId } from '@/lib/demo-utils'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { denied, scopeSchema, unavailable, type Result, type Source } from './model'

export function ContractsWorkspace({ children, library=false, fallback }: {
  children: (source: Source) => ReactNode; library?:boolean; fallback?:ReactNode
}) {
  const params = useSearchParams()
  const { currentSite, requestScope, workspaceAccessLost, error, refreshSites, isLoading } = useSite()
  const access = useScreenAccess()
  const site = currentSite?.id
  const demo = getDemoSiteId()
  const scope = scopeSchema.safeParse({ site, actor: requestScope?.actorId })
  if (workspaceAccessLost || (!demo && access.screenScopeStatus === 'denied')) return <Failure message={denied}/>
  if (error || (!demo && access.screenScopeStatus === 'unavailable')) return <Failure message={unavailable}
    retry={() => error ? void refreshSites() : access.retryScreenScope()}/>
  if (isLoading || (!demo && !access.isReady)) return fallback ?? <ContractsSkeleton route demo={!!demo}
    kind={library ? params.get('kind') === 'clause' ? 'clause' : 'template' : 'agreement'} board={params.get('view') === 'board'}/>
  const verified = access.verifiedWorkspaceLists
  const source: Source | null = demo || site?.startsWith('demo-')
    ? isKnownDemoSite(demo) && site === demo ? { site:demo, demo:true } : null
    : scope.success && requestScope?.siteId === site && verified?.siteId === site && verified?.isAdmin &&
      verified.actorId === scope.data.actor && access.canAccessNavKey('salesContracts') &&
      (!library || (access.canAccessNavKey('contractTemplates') && !access.blockedScreens?.includes('contractTemplates'))) ? { ...scope.data, demo:false } : null
  if (!source) return <Failure message={denied}/>
  return <main className="workspace-collection flex min-w-0 flex-col" key={`${source.site}:${source.demo ? 'demo' : source.actor}`}>
    {children(source)}
  </main>
}

export function Failure({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="space-y-3 p-6 text-sm"><p role="alert">{message}</p>
    {retry && <Button variant="outline" onClick={retry}>Retry</Button>}</div>
}

// Callers key this boundary by the complete request, so a pending read cannot
// expose a different filter, customer, or revision even for a single render.
export function Read<T>({ load, children, fallback = <ContractPanelSkeleton/> }: {
  load: () => Promise<Result<T>>; children: (value:T) => ReactNode; fallback?:ReactNode
}) {
  const [result,setResult] = useState<Result<T>>()
  const [attempt,setAttempt] = useState(0)
  const [request] = useState(() => load)
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      request().then(value => { if (active) setResult(value) }).catch(() => { if (active) setResult({error:unavailable}) })
    }, 150)
    return () => { active = false; clearTimeout(timer) }
  },[attempt,request])
  if (!result) return fallback
  if (result.data === undefined) return <Failure message={result.error || unavailable} retry={() => { setResult(undefined); setAttempt(n => n+1) }}/>
  return children(result.data)
}