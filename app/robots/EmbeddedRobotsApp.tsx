'use client'

import { useState } from 'react'
import type { HelpScreen } from '@/app/components/screen-assistant/screen-faqs'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { canvasConversationClassName } from '@/app/components/screen-assistant/pane-control-styles'
import type { CanvasChatHost, CanvasChatFrame } from './canvas-chat-context'

/** The route carries only public screen keys. The frame-local binding lets the
 * signed-in child detect a stale parent; it does not grant access to an instance. */
export function EmbeddedRobotsApp({ screen, originScreen, owner, session, canvasHost }: {
  screen?: HelpScreen['key']; originScreen?: string; owner: { actorId: string; siteId: string }; session: string
  canvasHost?: CanvasChatHost
}) {
  const query = new URLSearchParams({ instance: 'new', artifact: 'true', help: 'true' })
  if (screen) query.set('helpScreen', screen)
  if (originScreen) query.set('originScreen', originScreen)
  const src = `/robots?${query}`
  const [loadedSrc, setLoadedSrc] = useState<string>()
  return <div className="relative h-full min-h-0">
    <iframe ref={(node: CanvasChatFrame | null) => {
      if (!node || !canvasHost) return
      node.canvasChatHost = canvasHost
      return () => { delete node.canvasChatHost }
    }} title="Robots conversation" src={src} referrerPolicy="no-referrer" data-robots-help="true"
      data-robots-session={session} data-robots-actor={owner.actorId} data-robots-site={owner.siteId}
      onLoad={() => setLoadedSrc(src)} className="block h-full w-full border-0" />
    {loadedSrc !== src && <MessagesSkeleton presentation="embedded" showComposerSkeleton={false}
      className={`pointer-events-none bg-background ${screen === 'canvasEditor' ? canvasConversationClassName : 'absolute inset-0'}`} />}
  </div>
}