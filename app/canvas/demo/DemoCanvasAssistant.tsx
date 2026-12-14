'use client'

import type { ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import type { CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import { RobotsConversation } from '@/app/components/simple-messages-view/conversation'
import { AssistantLayout } from '@/app/components/screen-assistant/AssistantLayout'
import { automationFaqs } from '@/app/components/screen-assistant/faq-automation'
import { getBoundAssistantActions } from '@/app/components/screen-assistant/assistant-actions'
import { HelpPaneContent } from '@/app/components/screen-assistant/HelpPaneContent'

// The demo has no transport or instance binding; Robots supplies its read-only presentation.
export function DemoCanvasAssistant({ children, siteId, canvasId, version, selection }: {
  children: ReactNode; siteId: string; canvasId: string; version?: number; selection: CanvasEditorSelection | null
}) {
  const params = useSearchParams(), resource = selection?.hint.resource
  const available = resource?.kind === 'canvas' && resource.id === canvasId && (version === undefined || resource.version === version) &&
    params.get('artifact') !== 'true' && typeof window !== 'undefined' && window.self === window.top
  return <AssistantLayout hideToggle defaultPaired paneKey={available ? `demo:${siteId}:${canvasId}:${version ?? 'head'}` : null}
    body={<HelpPaneContent faq={automationFaqs.canvasDemo}
      assistant={<RobotsConversation presentation="preview" selection={selection}
        suggestedActions={getBoundAssistantActions({ screen: 'canvases', resourceId: canvasId, pinnedVersion: version, readOnly: true }, selection)}
        guide={automationFaqs.canvasDemo} />} />}>
    {children}
  </AssistantLayout>
}
