import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { validate as isUuid } from 'uuid'
import { Button } from '@/app/components/ui/button'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { getEmbeddedFaq } from '@/app/components/screen-assistant/screen-faqs'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import { canvasConversationClassName } from '@/app/components/screen-assistant/pane-control-styles'
import type { WorkspaceMessagesViewProps } from '@/app/components/simple-messages-view/types'
import { prepareHelpInstance } from '@/lib/robots/create-pending-instance'
import { claimHelpInstance, helpFrameSession, releaseDeniedHelpInstance } from './help-instance-binding'
import { helpConversationKey, prepareRememberedHelpInstance } from './remembered-help-instance'
import { NewInstanceButton } from '@/app/components/screen-assistant/NewInstanceButton'
import { bindCanvasChat, type CanvasChatFrame } from './canvas-chat-context'
import type { useWorkspaceTabs } from './use-workspace-tabs'

type Workspace = ReturnType<typeof useWorkspaceTabs>

/** Keyed by the verified frame/actor/site/screen and requested address. The `new`
 * route prepares an address, never a composer. A turn cannot change that address. */
export function EmbeddedHelpConversation({ input, actor, site, session, host, target, Messages, ...presentation }: {
  input: Workspace; actor: string; site: string; session: string; host: HostScreenContext; target: string
  Messages: ComponentType<WorkspaceMessagesViewProps>
} & Pick<WorkspaceMessagesViewProps, 'conversationContext' | 'suggestedActions'>) {
  const { searchParams, refreshRobots, handleNewInstanceCreated: select } = input
  const guide = searchParams.get('helpScreen'), origin = searchParams.get('originScreen')
  const binding = JSON.stringify([actor, site, session, host.key])
  const resource = helpConversationKey()
  const mounted = useRef(false), busy = useRef(false)
  const [failed, setFailed] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  // Router/search objects and RLS list snapshots can change during preparation.
  // They are not new allocation requests. Always act on the latest committed callbacks.
  const latest = useRef({ select, refreshRobots })
  useLayoutEffect(() => { latest.current = { select, refreshRobots } }, [select, refreshRobots])
  const prepare = useCallback(async (current: () => boolean, replaceId?: string, unavailable = false) => {
    const live = () => mounted.current && current() && helpFrameSession(actor, site, guide, origin) === session && helpConversationKey() === resource
    if (busy.current || !live()) return false
    busy.current = true
    let navigated = false
    try {
      const id = resource === undefined
        ? await prepareHelpInstance(site, actor, live, () => claimHelpInstance(binding, replaceId),
          deniedId => releaseDeniedHelpInstance(binding, deniedId))
        : await prepareRememberedHelpInstance(site, actor, host.key, resource, live,
          unavailable ? 'replace-unavailable' : replaceId ? 'new' : 'open')
      if (!id || !live()) return false
      // Only this iframe navigates, and before rendering the destination's composer.
      // The exact, current RLS row must also be in RobotsContext to mount or keep it.
      setSwitching(true)
      latest.current.select(id)
      navigated = true
      void latest.current.refreshRobots(site)
      return true
    } finally {
      // On success keep the synchronous + lock until the router commits the new ID.
      if (!navigated) busy.current = false
    }
  }, [actor, site, session, guide, origin, binding, host.key, resource])

  useEffect(() => {
    if (target !== 'new') return
    let active = true
    // StrictMode replay/abandoned mounts retire before scheduling authentication.
    void Promise.resolve().then(async () => {
      if (!active) return
      if (!await prepare(() => active) && active) setFailed(true)
    })
    return () => { active = false }
  }, [target, attempt, prepare])

  const instance = input.activeRobotInstance
  if (switching || target === 'new' || !isUuid(target) || input.selectedInstanceId !== target ||
      !instance || instance.id !== target || instance.site_id !== site || instance.is_archived) {
    const loading = switching || (target === 'new' ? !failed : input.isLoadingRobots)
    if (loading) return <MessagesSkeleton presentation="embedded" showComposerSkeleton={false}
      className={guide === 'canvasEditor' ? canvasConversationClassName : 'absolute inset-0 h-full'} />
    return <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-sm">
      <p role="status">This conversation is not available.</p>
      {resource !== undefined && <NewInstanceButton start={current => prepare(current, target, true)} />}
      <Button type="button" size="sm" variant="outline" onClick={() => {
        if (busy.current) return
        if (target === 'new') { setFailed(false); setAttempt(n => n + 1) }
        else void refreshRobots(site)
      }}>Retry loading conversation</Button>
    </div>
  }

  return <Messages {...presentation} activeRobotInstance={instance} hostScreen={host}
    className="absolute inset-0 h-full"
    hasTopHeaderSpace={false} assistantPane onHistoryChange={input.observeLogs} guide={getEmbeddedFaq(guide)}
    beginCanvasTurn={guide === 'canvasEditor' || guide === 'canvases' ? () => bindCanvasChat(window.frameElement as CanvasChatFrame | null,
      () => mounted.current && helpFrameSession(actor, site, guide, origin) === session, guide === 'canvasEditor') : undefined}
    helpContextHint={guide === 'canvasEditor' ? 'Ask uses the saved Canvas and selection. Requesting transcription or new captions sends clip audio to Azure and costs 0.1 credits per started 30 seconds, even if the edit fails.' : undefined}
    startInstance={current => prepare(current, target)} onMessageSent={input.setHasMessageBeenSent} />
}