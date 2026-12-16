'use client'

import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react'
import { v4 as uuid } from 'uuid'
import { usePathname, useSearchParams } from 'next/navigation'
import { useOptionalSite } from '@/app/context/SiteContext'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { AssistantLayout } from './AssistantLayout'
import { WorkspaceAssistantContext } from './workspace-assistant-context'
import { HelpPaneContent } from './HelpPaneContent'
import { generalFaq, getHelpScreen } from './screen-faqs'
import { getHostRouteKey, getHostScreenNavKey } from './host-screen'
import { getWorkspaceToolActions } from './workspace-tool-actions'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'

const DemoConversation = lazy(() => import('../simple-messages-view/preview').then(m => ({ default: m.PreviewRobotsConversation })))

/** Ordinary Help supplies a public screen descriptor, never the page's data or tools. */
export function WorkspaceWithAssistant({ children, topbar, sidebarWidth }: {
  children: ReactNode; topbar: ReactNode; sidebarWidth: number
}) {
  const pathname = usePathname()
  const search = useSearchParams()?.toString()
  const params = useMemo(() => new URLSearchParams(search), [search])
  const guide = useMemo(() => getHelpScreen(pathname, params), [pathname, params])
  const originScreen = useMemo(() => getHostRouteKey(pathname, params, guide), [pathname, params, guide])
  const siteId = useOptionalSite()?.currentSite?.id
  const access = useOptionalScreenAccess(), scope = access?.verifiedWorkspaceLists
  const demo = isKnownDemoSite(siteId)
  const navKey = guide?.navKey ?? getHostScreenNavKey(originScreen ?? null)
  const screenAllowed = !navKey || demo || (access?.isReady && access.canAccessNavKey(navKey))
  // Live Canvas pages own one persistent frame. Don't allocate a second instance
  // in the outer shell while the library or editor is still mounting.
  const canvasHost = guide?.key === 'canvasEditor' || (!demo && guide?.key === 'canvases')
  const canAsk = !canvasHost && screenAllowed && guide?.assistantMode !== false && (demo || (access?.isReady && scope && scope.siteId === siteId &&
    access.canAccessNavKey('robots') && access.canAccessNavKey('aiWorkspace')))
  const instance = guide?.key === 'contentCreator' || guide?.key === 'workflows' ? params.get('instance') : null
  const binding = params.get('artifact') !== 'true' && screenAllowed && (guide || canAsk)
    ? JSON.stringify([pathname, guide?.key, originScreen, instance, siteId, scope?.actorId, !!canAsk]) : null
  // The frame may unmount on close. Only this exact host lifetime can reopen its conversation.
  const [session, setSession] = useState<{ binding: string; id: string; open: boolean } | null>(null)
  if (session && session.binding !== binding) setSession(null)
  const openGeneral = () => { if (binding) setSession({ binding, id: session?.id ?? uuid(), open: true }) }
  const closeGeneral = useCallback(() => setSession(s => s?.open ? { ...s, open: false } : s), [])
  const active = !!binding && binding === session?.binding && session.open
  const faq = guide?.faq ?? generalFaq

  return <WorkspaceAssistantContext.Provider value={binding ? { openGeneral, closeGeneral,
    editorHelpRequested: canvasHost && active } : null}>
    {topbar}
    <AssistantLayout workspace={{ sidebarWidth }} hideToggle paneKey={binding} open={active} onOpenChange={closeGeneral}
      body={active && <HelpPaneContent faq={faq} hideHeader={guide?.key === 'robots'}
        assistant={canAsk ? (
        demo ? <Suspense fallback={null}><DemoConversation selection={null}
          suggestedActions={getWorkspaceToolActions(guide?.key ?? null)} guide={faq} /></Suspense> :
          scope && <EmbeddedRobotsApp screen={guide?.key} originScreen={originScreen} owner={scope} session={session.id} />
      ) : undefined} />}>
      {children}
    </AssistantLayout>
  </WorkspaceAssistantContext.Provider>
}