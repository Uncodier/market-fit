'use client'

import { useSearchParams } from 'next/navigation'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import type { ScreenBinding } from './contract'

/** UI affordance only. The same-origin proxy reauthenticates and rechecks
 * resource/instance visibility for each send and each private status read. */
export function useScreenAssistantAccess(screen: ScreenBinding['screen']) {
  const features = useCanvasFeatures(), access = useOptionalScreenAccess(), params = useSearchParams()
  const scope = access?.verifiedWorkspaceLists
  const enabled = screen === 'assets' ? features.screen_assistant === true : features.assistant === true && features.editor === true
  const keys = ['aiWorkspace', 'robots', screen, ...(screen === 'contentCreator' ? ['canvases'] : [])]
  if (!scope || !access?.isReady || !enabled || features.loading || features.unavailable || params.get('artifact') === 'true' ||
      (typeof window !== 'undefined' && window.self !== window.top) ||
      keys.some(key => !access.canAccessNavKey(key))) return null
  return { actorId: scope.actorId, siteId: scope.siteId }
}