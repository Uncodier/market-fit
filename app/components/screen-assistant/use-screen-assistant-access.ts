'use client'

import { useSearchParams } from 'next/navigation'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import { useOptionalSite } from '@/app/context/SiteContext'
import type { ScreenBinding } from './contract'

/** UI affordance only. The same-origin proxy reauthenticates and rechecks
 * resource/instance visibility for each send and each private status read. */
function useAssistantAccess(screen: ScreenBinding['screen']) {
  const features = useCanvasFeatures(), access = useOptionalScreenAccess(), params = useSearchParams()
  const scope = access?.verifiedWorkspaceLists
  const keys = ['aiWorkspace', 'robots', screen, ...(screen === 'contentCreator' ? ['canvases'] : [])]
  if (!scope || !access?.isReady || params.get('artifact') === 'true' ||
      (typeof window !== 'undefined' && window.self !== window.top) ||
      keys.some(key => !access.canAccessNavKey(key))) return null
  const contextual = !features.loading && !features.unavailable && (screen === 'assets'
    ? features.screen_assistant === true : features.assistant === true && features.editor === true)
  return { scope: { actorId: scope.actorId, siteId: scope.siteId }, contextual, editor: features.editor === true }
}

export function useScreenAssistantAccess(screen: ScreenBinding['screen']) {
  const access = useAssistantAccess(screen)
  return access?.contextual ? access.scope : null
}

/** General Robots remains available when only the optional private Canvas tools are off. */
export function useCanvasEditorAssistantAccess() {
  const access = useAssistantAccess('canvases')
  const siteId = useOptionalSite()?.currentSite?.id
  return access?.editor && access.scope.siteId === siteId ? access : null
}