'use client'

import { lazy, Suspense } from 'react'
import { MessagesSkeleton } from '@/app/components/skeletons/messages-skeleton'
import { bindingKey, type ScreenAssistantAdapter } from './contract'
import { AssistantLayout, type AssistantLayoutOptions } from './AssistantLayout'
import { HelpPaneContent } from './HelpPaneContent'
import { automationFaqs } from './faq-automation'

const RobotsAssistantPane = lazy(() => import('../simple-messages-view/embedded').then(m => ({ default: m.EmbeddedMessagesView })))

export function ScreenWithAssistant({ adapter, ...layout }: AssistantLayoutOptions & { adapter: ScreenAssistantAdapter | null }) {
  const screen = adapter?.binding.screen
  const key = screen === 'contentCreator' ? 'contentCanvas'
    : screen === 'canvases' && adapter?.binding.resourceId ? 'canvasEditor' : screen
  const guide = key ? automationFaqs[key] : null
  return <AssistantLayout {...layout} paneKey={adapter ? bindingKey(adapter.binding) : null} body={adapter && guide &&
    <HelpPaneContent faq={guide} assistant={
      <Suspense fallback={<MessagesSkeleton presentation="embedded" showComposerSkeleton={false} />}>
        <RobotsAssistantPane presentation="embedded" adapter={adapter} guide={guide} />
      </Suspense>} />} />
}
