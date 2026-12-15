'use client'

import { lazy, Suspense, useState } from 'react'
import { v4 as uuid } from 'uuid'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'
import { Button } from '@/app/components/ui/button'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { bindingKey, type ScreenAssistantAdapter } from './contract'
import { automationFaqs } from './faq-automation'
import { canvasConversationClassName } from './pane-control-styles'

const SelectionConversation = lazy(() => import('../simple-messages-view/embedded').then(m => ({ default: m.BoundRobotsConversation })))

export function CanvasEditorAssistant({ adapter, owner }: { adapter: ScreenAssistantAdapter | null; owner: { actorId: string; siteId: string } }) {
  const [session] = useState(() => uuid())
  const binding = adapter && bindingKey(adapter.binding)
  const [selectionSession, setSelectionSession] = useState<{ binding: string; open: boolean } | null>(null)
  // An empty projection is not a selection. Enter once on the first real pick;
  // later edits and playhead updates must not override a manual return to Robots.
  if (binding && selectionSession?.binding !== binding && adapter?.selection?.hint.selection.length) {
    setSelectionSession({ binding, open: true })
  } else if (selectionSession && selectionSession.binding !== binding && (binding || selectionSession.open)) {
    setSelectionSession(null)
  }
  const visited = !!binding && selectionSession?.binding === binding
  const usingSelection = visited && selectionSession.open

  // Keep the actual Robots app mounted: a late editor projection, tab switch, or
  // changing layers must not discard its draft/instance. Never copy between chats.
  return <div className="relative flex h-full min-h-0 flex-col">
    {binding && <div className="pointer-events-none absolute inset-x-10 top-0 z-20 flex h-[var(--workspace-header-height,64px)] items-center justify-center bg-transparent"
      role="group" aria-label="Assistant mode">
      <Button type="button" size="sm" variant="ghost" aria-pressed={usingSelection}
        className="pointer-events-auto h-8 rounded-md px-2 text-xs text-muted-foreground aria-[pressed=true]:text-foreground aria-[pressed=true]:underline underline-offset-4"
        title={usingSelection ? 'Return to your Robots conversation' : 'Open a private conversation about this Canvas selection'}
        onClick={() => setSelectionSession({ binding, open: !usingSelection })}>Canvas selection</Button>
    </div>}
    <div hidden={usingSelection} className="min-h-0 flex-1"><EmbeddedRobotsApp screen="canvasEditor" owner={owner} session={session} /></div>
    {visited && adapter && <div key={binding} hidden={!usingSelection} className="relative min-h-0 flex-1">
      <Suspense fallback={<MessagesSkeleton presentation="embedded" showComposerSkeleton={false} />}>
        <SelectionConversation adapter={adapter} guide={automationFaqs.canvasEditor} className={canvasConversationClassName} />
      </Suspense>
    </div>}
  </div>
}