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
import { helpConversationKey, prepareRememberedHelpInstance, previousHelpInstance, type HelpInstanceAction } from './remembered-help-instance'
import { ReconnectHelpConversation } from './reconnect-help-conversation'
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
  const [missing, setMissing] = useState<string | null | undefined>()
  const [creationError, setCreationError] = useState(false)
  const [failed, setFailed] = useState(false)
  const [checking, setChecking] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  // Router/search objects and RLS list snapshots can change during preparation.
  // They are not new allocation requests. Always act on the latest committed callbacks.
  const latest = useRef({ select, refreshRobots })
  useLayoutEffect(() => { latest.current = { select, refreshRobots } }, [select, refreshRobots])
  const isLive = useCallback(() => mounted.current && helpFrameSession(actor, site, guide, origin) === session &&
    helpConversationKey() === resource, [actor, site, guide, origin, session, resource])
  const prepare = useCallback(async (current: () => boolean, action: HelpInstanceAction = 'open') => {
    const live = () => current() && isLive()
    if (busy.current || !live()) return false
    busy.current = true
    setChecking(true)
    let navigated = false
    try {
      const id = resource === undefined
        ? await prepareHelpInstance(site, actor, live, () => claimHelpInstance(binding, action === 'new' ? target : undefined),
          { screen: host.key }, deniedId => releaseDeniedHelpInstance(binding, deniedId))
        : await prepareRememberedHelpInstance(site, actor, host.key, resource, live, action, raw => {
          if (live()) setMissing(raw)
        })
      if (!id || !live()) return false
      if (id === target) {
        await latest.current.refreshRobots(site)
        return true
      }
      // Only this iframe navigates, and before rendering the destination's composer.
      // The exact, current RLS row must also be in RobotsContext to mount or keep it.
      setSwitching(true)
      latest.current.select(id)
      navigated = true
      void latest.current.refreshRobots(site)
      return true
    } finally {
      // On success keep the synchronous + lock until the router commits the new ID.
      if (!navigated) {
        busy.current = false
        if (mounted.current) setChecking(false)
      }
    }
  }, [actor, site, binding, host.key, resource, target, isLive])

  useEffect(() => {
    if (target !== 'new') return
    let active = true
    // StrictMode replay/abandoned mounts retire before scheduling authentication.
    void Promise.resolve().then(async () => {
      if (!active) return
      if (!await prepare(() => active, resource === undefined ? 'open' : 'lookup') && active) setFailed(true)
    })
    return () => { active = false }
  }, [target, attempt, prepare, resource])

  const empty = target === 'new' && resource !== undefined && missing !== undefined
  async function createForSend() {
    if (resource === undefined || missing === undefined || !isLive() || busy.current) return undefined
    busy.current = true
    try {
      const id = await prepareRememberedHelpInstance(site, actor, host.key, resource, isLive, { createFrom: missing })
      if (!id && isLive()) setCreationError(true)
      return id && isLive() ? id : undefined
    } finally {
      busy.current = false
    }
  }
  const instance = empty ? null : input.activeRobotInstance
  if (switching || (!empty && (target === 'new' || !isUuid(target) || input.selectedInstanceId !== target ||
      !instance || instance.id !== target || instance.site_id !== site || instance.is_archived))) {
    const loading = switching || (target === 'new' ? !failed : input.isLoadingRobots)
    if (loading) return <MessagesSkeleton presentation="embedded" showComposerSkeleton={false}
      className={guide === 'canvasEditor' ? canvasConversationClassName : 'absolute inset-0 h-full'} />
    return <div className="flex h-full flex-col items-center gap-3 overflow-y-auto px-4 py-16 text-sm">
      <p role="status" className="mt-auto text-center">This conversation is not available.</p>
      {resource !== undefined && <NewInstanceButton disabled={checking} start={current => prepare(current, 'replace-unavailable')} />}
      <Button type="button" size="sm" variant="outline" disabled={checking} onClick={() => {
        if (busy.current) return
        if (target === 'new') { setFailed(false); setAttempt(n => n + 1) }
        else void refreshRobots(site)
      }}>Retry loading conversation</Button>
      {guide === 'canvasEditor' && resource !== undefined && <ReconnectHelpConversation disabled={checking}
        previousId={previousHelpInstance(site, actor, host.key, resource)}
        reconnect={id => prepare(() => true, { reconnect: id })} />}
      <div className="mb-auto" />
    </div>
  }

  return <Messages {...presentation}
    createCanvasInstance={empty ? createForSend : undefined}
    onNewInstanceCreated={empty ? id => { if (isLive()) latest.current.select(id) } : undefined}
    conversationContext={creationError ? <p role="alert">Could not confirm the conversation. Reopen Canvas to check before sending again.</p> : presentation.conversationContext}
    activeRobotInstance={instance} hostScreen={host}
    className="absolute inset-0 h-full"
    hasTopHeaderSpace={false} assistantPane onHistoryChange={input.observeLogs} guide={getEmbeddedFaq(guide)}
    beginCanvasTurn={guide === 'canvasEditor' || guide === 'canvases' ? () => bindCanvasChat(window.frameElement as CanvasChatFrame | null,
      () => mounted.current && helpFrameSession(actor, site, guide, origin) === session, guide === 'canvasEditor') : undefined}
    helpContextHint={guide === 'canvasEditor' ? 'Ask uses the saved Canvas and selection. Requesting transcription or new captions sends clip audio to Azure and costs 0.1 credits per started 30 seconds, even if the edit fails.' : undefined}
    startInstance={current => prepare(current, empty ? { createFrom: missing } : 'new')} onMessageSent={input.setHasMessageBeenSent} />
}