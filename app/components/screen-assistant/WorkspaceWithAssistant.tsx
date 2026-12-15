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
  const canAsk = screenAllowed && guide?.assistantMode !== false && (demo || (access?.isReady && scope && scope.siteId === siteId &&
    access.canAccessNavKey('robots') && access.canAccessNavKey('aiWorkspace')))
  const instance = guide?.key === 'contentCreator' || guide?.key === 'workflows' ? params.get('instance') : null
  const binding = params.get('artifact') !== 'true' && screenAllowed && (guide || canAsk)
    ? JSON.stringify([pathname, guide?.key, instance, siteId, scope?.actorId, !!canAsk]) : null
  const [opened, setOpened] = useState<string | null>(null)
  const closeGeneral = useCallback(() => setOpened(null), [])
  if (opened !== null && opened !== binding) setOpened(null)
  const active = !!binding && binding === opened
  const faq = guide?.faq ?? generalFaq
  const embedSrc = `/robots?instance=new&artifact=true&help=true${guide ? `&helpScreen=${guide.key}` : ''}`

  return <WorkspaceAssistantContext.Provider value={binding ? { openGeneral: () => setOpened(binding), closeGeneral } : null}>
    {topbar}
    <AssistantLayout workspace={{ sidebarWidth }} hideToggle paneKey={binding} open={active} onOpenChange={closeGeneral}
      body={active && <HelpPaneContent faq={faq} hideHeader={guide?.key === 'robots'}
        notice={guide?.key === 'canvasEditor' ? 'The Canvas assistant is unavailable. You can still use the editor guides below.' : undefined}
        assistant={canAsk ? (
        demo ? <Suspense fallback={null}><DemoConversation selection={null}
          suggestedActions={getWorkspaceToolActions(guide?.key ?? null)} guide={faq} /></Suspense> :
          <iframe title="Robots conversation" className="block h-full w-full border-0" src={embedSrc} loading="lazy" />
      ) : undefined} />}>
      {children}
    </AssistantLayout>
  </WorkspaceAssistantContext.Provider>
}