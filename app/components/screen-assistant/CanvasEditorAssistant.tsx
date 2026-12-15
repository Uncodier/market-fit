'use client'

import { lazy, Suspense, useState } from 'react'
import { EmbeddedRobotsApp } from '@/app/robots/EmbeddedRobotsApp'
import { Button } from '@/app/components/ui/button'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { bindingKey, type ScreenAssistantAdapter } from './contract'
import { automationFaqs } from './faq-automation'

const SelectionConversation = lazy(() => import('../simple-messages-view/embedded').then(m => ({ default: m.BoundRobotsConversation })))

export function CanvasEditorAssistant({ adapter }: { adapter: ScreenAssistantAdapter | null }) {
  const binding = adapter && bindingKey(adapter.binding)
  const [selectionSession, setSelectionSession] = useState<{ binding: string; open: boolean } | null>(null)
  if (selectionSession && selectionSession.binding !== binding) setSelectionSession(null)
  const visited = !!binding && selectionSession?.binding === binding
  const usingSelection = visited && selectionSession.open

  // Keep the actual Robots app mounted: a late editor projection, tab switch, or
  // changing layers must not discard its draft/instance. Never copy between chats.
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex h-[var(--workspace-header-height,64px)] shrink-0 items-center justify-center gap-1 border-b px-10"
      role="group" aria-label="Assistant mode">
      <Button type="button" size="sm" variant={!usingSelection ? 'secondary' : 'ghost'} aria-pressed={!usingSelection}
        onClick={() => setSelectionSession(current => current && { ...current, open: false })}>Robots</Button>
      {binding && <Button type="button" size="sm" variant={usingSelection ? 'secondary' : 'ghost'} aria-pressed={usingSelection}
        title="Open a private conversation about this Canvas selection" onClick={() => setSelectionSession({ binding, open: true })}>Canvas selection</Button>}
    </div>
    <div hidden={usingSelection} className="min-h-0 flex-1"><EmbeddedRobotsApp screen="canvasEditor" /></div>
    {visited && adapter && <div key={binding} hidden={!usingSelection} className="relative min-h-0 flex-1">
      <Suspense fallback={<MessagesSkeleton presentation="embedded" showComposerSkeleton={false} />}>
        <SelectionConversation adapter={adapter} guide={automationFaqs.canvasEditor} />
      </Suspense>
    </div>}
  </div>
}