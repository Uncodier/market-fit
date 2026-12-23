"use client"

import { Suspense } from "react"
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useSearchParams } from 'next/navigation'
import RobotsShape from '@/app/workspace-preview/robots-shape'
import { ToolbarShape } from '@/app/workspace-preview/ToolbarShape'
import { RoutePending, usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { useRobots } from '@/app/context/RobotsContext'
import "@/app/styles/iframe-containment.css"
import { useRobotsController } from "./use-robots-controller"
import { useInstanceCreation } from "./use-instance-creation"
import { useInstanceActions } from "./use-instance-actions"
import { useBrowserWorkspace } from "./use-browser-workspace"
import { useBrowserPresentation } from "./use-browser-presentation"
import { useWorkspaceTabs } from "./use-workspace-tabs"
import { InstanceHeader } from "./instance-header"
import { InstanceModals } from "./instance-modals"
import { RobotsWorkspace } from "./robots-workspace"
import { MobileInstanceList } from "./mobile-instance-list"
import { MobileInstanceToolbar } from "./mobile-instance-toolbar"
import { useMobileInstanceNavigation } from "./use-mobile-instance-navigation"
import styles from "./mobile-instance-screens.module.css"
import { cn } from '@/lib/utils'
import { canvasControlTheme } from '@/app/components/screen-assistant/pane-control-styles'

function PendingRobots() {
  const query = useSearchParams()
  const embedded = query.get('artifact') === 'true'
  return <div role="status" aria-busy="true" aria-label="Loading" className={embedded ? 'h-full' : 'h-full pt-[var(--topbar-height,64px)]'}>
    <RobotsShape mode={query.get('mode')} />
  </div>
}

export default function RobotsPage() {
  const pending = <RoutePending screen="workflows"><Suspense fallback={<ToolbarShape />}><PendingRobots /></Suspense></RoutePending>
  return <Suspense fallback={pending}><RobotsPageContent /></Suspense>
}

function RobotsPageContent() {
  const controller = useRobotsController()
  const { loadedInstanceCount } = controller
  const creation = useInstanceCreation(controller)
  const actions = useInstanceActions(creation)
  const browser = useBrowserWorkspace(actions)
  const presentation = useBrowserPresentation(browser)
  const workspace = useWorkspaceTabs(presentation)
  const { isMobileWorkspace, showList, selectInstance } = useMobileInstanceNavigation(workspace)
  const { error } = useRobots()
  const preview = usePreviewHandoff('workflows', controller.isLoadingRobots && !error &&
    workspace.searchParams.get('mode') === 'workflow' && !workspace.searchParams.get('instance'))
  if (preview) return preview
  if (workspace.searchParams.get('artifact') === 'true' && workspace.searchParams.get('help') === 'true') {
    return <div className={cn('relative h-dvh', workspace.searchParams.get('helpScreen') === 'canvasEditor' && canvasControlTheme)}><RobotsWorkspace {...workspace} /></div>
  }
  return (
    <div className={`flex flex-col h-full min-h-0 w-full ${workspace.isCanvasMode ? 'overflow-visible' : 'overflow-hidden'} relative ${isMobileWorkspace ? 'pt-[var(--topbar-height,64px)]' : ''}`}>
      <TopBarListState empty={loadedInstanceCount === undefined ? undefined : loadedInstanceCount === 0} />
      {!isMobileWorkspace && <InstanceHeader {...workspace} />}
      {isMobileWorkspace && !showList && <MobileInstanceToolbar {...workspace} />}
      <InstanceModals {...workspace} />
      {showList && <MobileInstanceList key={workspace.currentSite?.id} {...workspace} onSelect={selectInstance} />}
      {/* A translated ancestor temporarily anchors fixed canvas controls to the detail pane. */}
      <div hidden={showList} className={showList ? "hidden" : cn(
        isMobileWorkspace ? 'relative flex-1 min-h-0' : 'absolute inset-0',
        !workspace.isCanvasMode && styles.detail,
      )} aria-hidden={showList}>
        <RobotsWorkspace {...workspace} />
      </div>
    </div>
  )
}
