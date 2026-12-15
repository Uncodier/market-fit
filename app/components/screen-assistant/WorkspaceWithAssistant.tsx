'use client'

import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useOptionalSite } from '@/app/context/SiteContext'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { AssistantLayout } from './AssistantLayout'
import { WorkspaceAssistantContext } from './workspace-assistant-context'
import { HelpPaneContent } from './HelpPaneContent'
import { generalFaq, getHelpScreen } from './screen-faqs'
import { getWorkspaceToolActions } from './workspace-tool-actions'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'

const DemoConversation = lazy(() => import('../simple-messages-view/preview').then(m => ({ default: m.PreviewRobotsConversation })))

/** Help has static screen guidance. The fallback conversation never receives the page's selection or tools. */
export function WorkspaceWithAssistant({ children, topbar, sidebarWidth }: {
  children: ReactNode; topbar: ReactNode; sidebarWidth: number
}) {
  const pathname = usePathname()
  const search = useSearchParams()?.toString()
  const params = useMemo(() => new URLSearchParams(search), [search])
  const guide = useMemo(() => getHelpScreen(pathname, params), [pathname, params])
  const siteId = useOptionalSite()?.currentSite?.id
  const access = useOptionalScreenAccess(), scope = access?.verifiedWorkspaceLists
  const demo = isKnownDemoSite(siteId)
  const screenAllowed = !guide?.navKey || demo || (access?.isReady && access.canAccessNavKey(guide.navKey))
  // Canvas detail owns its one persistent frame. Don't start another instance/draft in
  // the outer shell while the editor gate is still mounting.
  const editorHost = guide?.key === 'canvasEditor'
  const canAsk = !editorHost && screenAllowed && guide?.assistantMode !== false && (demo || (access?.isReady && scope && scope.siteId === siteId &&
    access.canAccessNavKey('robots') && access.canAccessNavKey('aiWorkspace')))
  const instance = guide?.key === 'contentCreator' || guide?.key === 'workflows' ? params.get('instance') : null
  const binding = params.get('artifact') !== 'true' && screenAllowed && (guide || canAsk)
    ? JSON.stringify([pathname, guide?.key, instance, siteId, scope?.actorId, !!canAsk]) : null
  const [opened, setOpened] = useState<string | null>(null)
  const closeGeneral = useCallback(() => setOpened(null), [])
  if (opened !== null && opened !== binding) setOpened(null)
  const active = !!binding && binding === opened
  const faq = guide?.faq ?? generalFaq

  return <WorkspaceAssistantContext.Provider value={binding ? { openGeneral: () => setOpened(binding), closeGeneral,
    editorHelpRequested: editorHost && active } : null}>
    {topbar}
    <AssistantLayout workspace={{ sidebarWidth }} hideToggle paneKey={binding} open={active} onOpenChange={closeGeneral}
      body={active && <HelpPaneContent faq={faq} hideHeader={guide?.key === 'robots'}
        assistant={canAsk ? (
        demo ? <Suspense fallback={null}><DemoConversation selection={null}
          suggestedActions={getWorkspaceToolActions(guide?.key ?? null)} guide={faq} /></Suspense> :
          <EmbeddedRobotsApp screen={guide?.key} />
      ) : undefined} />}>
      {children}
    </AssistantLayout>
  </WorkspaceAssistantContext.Provider>
}