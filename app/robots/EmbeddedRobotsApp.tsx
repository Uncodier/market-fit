'use client'

import { useState } from 'react'
import type { HelpScreen } from '@/app/components/screen-assistant/screen-faqs'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { canvasConversationClassName } from '@/app/components/screen-assistant/pane-control-styles'
import type { CanvasChatHost, CanvasChatFrame } from './canvas-chat-context'
import type { HelpConversationFrame } from './remembered-help-instance'

/** The route carries only public screen keys. The frame-local binding lets the
 * signed-in child detect a stale parent; it does not grant access to an instance. */
export function EmbeddedRobotsApp({ screen, originScreen, owner, session, canvasHost, conversationKey }: {
  screen?: HelpScreen['key']; originScreen?: string; owner: { actorId: string; siteId: string }; session: string
  canvasHost?: CanvasChatHost
  /** Opt into browser-local reuse for one stable resource, not a revision or a URL. */
  conversationKey?: string
}) {
  const query = new URLSearchParams({ instance: 'new', artifact: 'true', help: 'true' })
  if (screen) query.set('helpScreen', screen)
  if (originScreen) query.set('originScreen', originScreen)
  const src = `/robots?${query}`
  const frameKey = JSON.stringify([src, owner.actorId, owner.siteId, session, conversationKey])
  const [loadedFrame, setLoadedFrame] = useState<string>()
  return <div className="relative h-full min-h-0">
    <iframe key={frameKey} ref={(node: (CanvasChatFrame & HelpConversationFrame) | null) => {
      if (!node) return
      if (canvasHost) node.canvasChatHost = canvasHost
      if (conversationKey !== undefined) node.helpConversationKey = conversationKey
      return () => { delete node.canvasChatHost; delete node.helpConversationKey }
    }} title="Robots conversation" src={src} referrerPolicy="no-referrer" data-robots-help="true"
      data-robots-session={session} data-robots-actor={owner.actorId} data-robots-site={owner.siteId}
      onLoad={() => setLoadedFrame(frameKey)} className="block h-full w-full border-0" />
    {loadedFrame !== frameKey && <MessagesSkeleton presentation="embedded" showComposerSkeleton={false}
      className={`pointer-events-none bg-background ${screen === 'canvasEditor' ? canvasConversationClassName : 'absolute inset-0'}`} />}
  </div>
}