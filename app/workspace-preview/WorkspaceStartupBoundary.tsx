"use client"

import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useAuthContext } from '@/app/components/auth/auth-context'
import { Button } from '@/app/components/ui/button'
import { WorkspaceScreenFrame } from './WorkspaceScreenFrame'
import { PreviewHandoff } from './preview-handoff'
import { useSite } from '@/app/context/SiteContext'
import { hasSettledSiteSettings } from '@/app/context/site-types'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { useLocalization } from '@/app/context/LocalizationContext'
import { getDemoSiteId } from '@/lib/demo-utils'
import { workspacePreviewRoute, type PreviewRoute } from './routes'
import { PREVIEW_LIMIT, WorkspacePreviewError, type WorkspacePreviewRow } from './types'

type Startup = { route: PreviewRoute; phase: 'checking' | 'preview' | 'denied' | 'missing' | 'unavailable';
  siteId?: string; actorId?: string; retry: () => void; syncFailed: boolean;
  retain: (result: Ready) => void; release: () => void; handoff?: Ready }
type Ready = { phase: 'ready'; rows: WorkspacePreviewRow[]; windowKey?: string }
type Projection = { route: PreviewRoute; proof: object; result: Ready }
const StartupContext = createContext<Startup | null>(null)
const ScreenContext = createContext<PreviewRoute['screen'] | undefined>(undefined)
export const useWorkspaceStartup = () => useContext(StartupContext)

export function WorkspaceStartupBoundary({ pathname, search, children }: { pathname: string; search: string; children: ReactNode }) {
  const route = useMemo(() => workspacePreviewRoute(pathname, search), [pathname, search])
  // No client/private reads or new prerequisites on POS, detail, editor, public,
  // demo, filtered or unregistered routes. They retain their own admission.
  // Records filters its loaded list in place. Keep the same parent for the
  // index and its category URLs without enabling previews on filtered routes.
  if (!route && pathname !== '/records') return children
  return <ReviewStartup route={route}>{children}</ReviewStartup>
}

function ReviewStartup({ route, children }: { route: PreviewRoute | undefined; children: ReactNode }) {
  const auth = useAuthContext()
  const site = useSite()
  const access = useOptionalScreenAccess()
  const actor = auth.isLoading || auth.user?.is_anonymous ? undefined : auth.user?.id
  const live = site.currentSite?.id
  const target = site.requestScope
  const matches = !!actor && target?.actorId === actor && (!live || live === target.siteId)
  const proof = access?.verifiedWorkspaceLists
  const confirmed = matches && proof?.actorId === actor && proof.siteId === target.siteId
  const [projection, setProjection] = useState<Projection | null>(null)
  const retain = useCallback((result: Ready) => {
    if (proof && route && result.rows.length) setProjection({ route, proof, result })
  }, [proof, route])
  const release = useCallback(() => setProjection(previous => previous?.proof === proof && previous?.route === route ? null : previous), [proof, route])
  const rejectedScope = access?.screenScopeStatus === 'unavailable'
  const retry = useCallback(() => {
    if (rejectedScope || (!site.error && access?.screenScopeStatus === 'legacy' && !access.legacyWorkspaceListsAllowed)) access?.retryScreenScope()
    else void site.refreshSites({ recoverMissingList: true })
  }, [rejectedScope, access, site])
  const demo = getDemoSiteId()
  const valid = !!route && !demo && confirmed && access?.screenScopeStatus === 'ready' && access.isReady && access.canAccessNavKey(route.screen)
  const keep = valid && projection?.proof === proof && projection?.route === route && !site.error
  if (projection && !keep) setProjection(null)
  const handoff = keep && live && !site.isLoading && hasSettledSiteSettings(site.currentSite) ? projection?.result : undefined
  useEffect(() => {
    if (!handoff) return
    const timer = setTimeout(release, DEADLINE_MS)
    return () => clearTimeout(timer)
  }, [handoff, release])
  if (demo && live === demo && !site.isLoading) return children
  const scopeKey = JSON.stringify([route?.screen ?? 'records', actor, matches && target.siteId])
  const screen = route?.screen ?? 'records'
  const content = <ScreenContext.Provider value={screen}>{children}</ScreenContext.Provider>
  if (!route) return <StartupContext.Provider key={scopeKey} value={null}>{content}</StartupContext.Provider>
  const blocked = !auth.isLoading && (!actor || (matches && (access?.screenScopeStatus === 'denied' ||
    (access?.isReady && !access.canAccessNavKey(route.screen)))))
  // For settled legacy/location-scoped reads, defer to their original actors,
  // screen guards and backend permissions. A provisional read requires proof.
  const settledLegacy = access?.screenScopeStatus === 'legacy' && access.legacyWorkspaceListsAllowed && !site.error &&
    !!live && site.sites.some(row => row.id === live)
  const phase = demo ? 'checking' : blocked ? 'denied' : valid ? 'preview'
    : matches && access?.screenScopeStatus === 'loading' ? 'checking'
    : rejectedScope || (!site.isLoading && (site.error || (site.sitesLoaded && access?.screenScopeStatus === 'legacy' && !settledLegacy))) ? 'unavailable'
    : !auth.isLoading && !site.isLoading && !live && !target ? 'missing' : 'checking'
  const interactive = !demo && matches && live && !site.isLoading && hasSettledSiteSettings(site.currentSite) && !blocked &&
    (access?.screenScopeStatus === 'ready' || settledLegacy)
  return <StartupContext.Provider key={scopeKey}
    value={interactive && !handoff ? null : { route, phase, retry, retain, release, handoff, actorId: actor, siteId: matches ? target.siteId : undefined,
    syncFailed: !!site.error && !site.isLoading }}>{content}</StartupContext.Provider>
}

// A fast hydration costs zero preview requests. A slow one may run one bounded
// projection with its own access checks. It never populates the full page cache.
export const PREVIEW_DELAY_MS = 350
const DEADLINE_MS = 5_000
type Result = { phase: 'loading' | 'denied' | 'failed' | 'stalled' | 'timedOut' } | Ready

function VerifiedPreview({ scope }: { scope: Startup & { actorId: string; siteId: string } }) {
  const { t } = useLocalization()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Result>({ phase: 'loading' })
  const { route, siteId, actorId, retain, release, syncFailed } = scope
  // Even a same-role recheck replaces the proof. Reset before paint rather than
  // letting an old successful result get associated with the new proof.
  const [owner, setOwner] = useState(() => ({ retain }))
  if (owner.retain !== retain) {
    setOwner({ retain })
    setResult({ phase: 'loading' })
  }
  useLayoutEffect(() => {
    if (!syncFailed && result.phase === 'ready') retain(result)
  }, [result, retain, syncFailed])
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let deadline: ReturnType<typeof setTimeout> | undefined
    const start = setTimeout(() => {
      deadline = setTimeout(() => { controller.abort(); setResult({ phase: 'stalled' }) }, DEADLINE_MS)
      let windowKey: string | undefined
      void Promise.resolve().then(() => route.load({ actorId, siteId, signal: controller.signal,
        onWindow: key => { windowKey = key },
      })).then(rows => {
        if (controller.signal.aborted) return
        if (!Array.isArray(rows) || rows.length > PREVIEW_LIMIT || rows.some(r => !r || typeof r.id !== 'string' || !r.id ||
          typeof r.label !== 'string' || (r.detail !== undefined && typeof r.detail !== 'string'))) {
          throw new WorkspacePreviewError()
        }
        setResult({ phase: 'ready', rows, windowKey })
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ phase: error instanceof WorkspacePreviewError && error.denied ? 'denied' : 'failed' })
      }).finally(() => {
        clearTimeout(deadline)
        if (active && controller.signal.aborted) setResult({ phase: 'timedOut' })
      })
    }, PREVIEW_DELAY_MS)
    return () => { active = false; clearTimeout(start); clearTimeout(deadline); controller.abort() }
  }, [route, siteId, actorId, attempt, retain])

  const failed = result.phase === 'failed' || result.phase === 'timedOut'
  if (result.phase === 'loading' && !scope.syncFailed) return <WorkspaceScreenFrame screen={route.screen} />
  const canRetry = result.phase !== 'stalled' && result.phase !== 'denied' && (failed || scope.syncFailed)
  if (result.phase === 'ready' && !syncFailed) return <PreviewRows rows={result.rows} route={route} />
  const preview = <section aria-label={t('workspacePreview.title')} className="space-y-3 p-6" aria-busy={result.phase === 'loading'}>
    <p className="text-sm text-muted-foreground" role="status">{t(result.phase === 'stalled' ? 'workspacePreview.stalled' : result.phase === 'denied' ? 'workspacePreview.denied' : failed ? 'workspacePreview.failed'
      : scope.syncFailed ? 'workspacePreview.syncFailed' : 'workspacePreview.title')}</p>
    {result.phase === 'ready' && <RowList rows={result.rows} />}
    {canRetry && <Button type="button" variant="outline" size="sm" onClick={() => {
      if (failed) { release(); setResult({ phase: 'loading' }); setAttempt(n => n + 1) }
      if (scope.syncFailed) scope.retry()
    }}>{t('common.retry')}</Button>}
    {(result.phase === 'stalled' || result.phase === 'timedOut') && <Button type="button" variant="outline" size="sm"
      onClick={() => window.location.reload()}>{t('workspacePreview.reload')}</Button>}
  </section>
  return <WorkspaceScreenFrame screen={route.screen}>{preview}</WorkspaceScreenFrame>
}

function RowList({ rows }: { rows: WorkspacePreviewRow[] }) {
  const { t } = useLocalization()
  return rows.length ? <ul className="divide-y rounded-md border">{rows.map(row => <li key={row.id}
    className="flex items-center justify-between gap-4 px-4 py-2 text-sm"><span className="truncate">{row.label}</span>
    {row.detail && <span className="truncate text-muted-foreground">{row.detail}</span>}</li>)}</ul>
    : <p className="text-sm">{t('workspacePreview.empty')}</p>
}

function PreviewRows({ rows, route, bodyOnly = false }: { rows: WorkspacePreviewRow[]; route: PreviewRoute; bodyOnly?: boolean }) {
  const { t } = useLocalization()
  const body = <section aria-label={t('workspacePreview.title')} className="space-y-3 p-6" data-read-only-preview={route.screen}>
    <p role="status" className="text-sm text-muted-foreground">{t('workspacePreview.title')}</p>
    <RowList rows={rows} />
  </section>
  return bodyOnly ? body : <WorkspaceScreenFrame screen={route.screen}>{body}</WorkspaceScreenFrame>
}

export function WorkspaceStartupContent({ children }: { children: ReactNode }) {
  const scope = useWorkspaceStartup()
  const screen = useContext(ScreenContext)
  const { t } = useLocalization()
  const handoff = useMemo(() => scope?.handoff ? {
    screen: scope.route.screen, release: scope.release, windowKey: scope.handoff.windowKey,
    content: scope.route.screen === 'workflows'
      ? <div className="pt-[var(--topbar-height,64px)]"><PreviewRows rows={scope.handoff.rows} route={scope.route} /></div>
      : <PreviewRows rows={scope.handoff.rows} route={scope.route} />,
    body: <PreviewRows rows={scope.handoff.rows} route={scope.route} bodyOnly />,
  } : null, [scope])
  // Keep the same provider/boundary when releasing rows: remounting the page
  // here would restart the request that just completed.
  if (!screen) return children
  if (!scope || handoff) return <PreviewHandoff.Provider value={handoff}>
    <Suspense fallback={handoff?.content ?? <WorkspaceScreenFrame screen={screen} />}>
      {children}
    </Suspense>
  </PreviewHandoff.Provider>
  if (scope.phase === 'checking' || scope.phase === 'preview') {
    const content = scope.phase === 'preview' && scope.actorId && scope.siteId ? <VerifiedPreview
      key={JSON.stringify([scope.route.screen, scope.actorId, scope.siteId])}
      scope={{ ...scope, actorId: scope.actorId, siteId: scope.siteId }} /> : <WorkspaceScreenFrame screen={scope.route.screen} />
    // Robots owns the viewport; other workspace routes already reserve the top bar.
    return scope.route.screen === 'workflows' ? <div className="pt-[var(--topbar-height,64px)]">{content}</div> : content
  }
  return <div className="space-y-3 p-6 text-sm" role="status">
    {t(scope.phase === 'unavailable' ? 'workspacePreview.failed' : scope.phase === 'denied' ? 'workspacePreview.denied'
      : 'noSiteSelected')}
    {scope.phase === 'unavailable' && <div><Button size="sm" variant="outline" onClick={scope.retry}>{t('common.retry')}</Button></div>}
    {scope.phase === 'missing' && <div><Link href="/projects" prefetch={false} className="underline">{t('chat.workspace.choose')}</Link></div>}
  </div>
}