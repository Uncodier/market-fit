"use client"

import { Tabs } from "@/app/components/ui/tabs"
import { useState } from 'react'
import { CardWithAssistant } from '@/app/components/screen-assistant/CardWithAssistant'
import { getEmbeddedFaq, getHelpNavKey } from '@/app/components/screen-assistant/screen-faqs'
import { getWorkspaceToolActions } from '@/app/components/screen-assistant/workspace-tool-actions'
import { allowedWorkspaceTools, screenToolActions, visibleWorkspaceActions } from '@/app/components/screen-assistant/workspace-action-visibility'
import { useMcpToolCatalog } from '@/app/services/use-mcp-tool-catalog'
import { Button } from '@/app/components/ui/button'
import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'

import { Globe, ExternalLink, RotateCw, Monitor, Laptop, Tablet, Smartphone, Download, Archive, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from "@/app/components/ui/icons"

import { ResponsiveTabsList } from "@/app/components/ui/responsive-tabs-list"

import { BrowserSkeleton } from "@/app/components/skeletons/browser-skeleton"
import { MessagesSkeleton } from "@/app/components/skeletons/messages-skeleton"
import { WorkflowSkeleton } from "@/app/components/skeletons/workflow-skeleton"

import dynamic from "next/dynamic"

import { cn } from "@/lib/utils"
import { cloudRevisionFormat } from '@/lib/cloud-file-url'
const WorkspaceMessagesView = dynamic(
  () => import("@/app/components/simple-messages-view/workspace-messages").then((m) => m.WorkspaceMessagesView),
  { ssr: false, loading: () => <MessagesSkeleton showComposerSkeleton={false} hasTopHeaderSpace={false} className="h-full absolute inset-0" /> }
)
const WorkflowPanel = dynamic(
  () => import("@/app/components/workflows/workflow-panel").then((m) => m.WorkflowPanel),
  { ssr: false, loading: () => <WorkflowSkeleton /> }
)
const ZipViewer = dynamic(
  () => import("@/app/components/simple-messages-view/components/ZipViewer").then((m) => m.ZipViewer),
  { ssr: false }
)

const CloudFilesViewer = dynamic(() => import('./cloud-files-viewer').then(m => m.CloudFilesViewer), { ssr: false })
const ImprentaPanel = dynamic(
  () => import("@/app/components/agents/imprenta-panel").then((m) => m.ImprentaPanel),
  { ssr: false }
)

import { getScreenMetadata } from "./screen-metadata"
import { RequirementRunnerCard } from './requirement-runner-card'
import { robotConnectorHint } from '@/lib/navigation/robot-connector-hint'
import type { useWorkspaceTabs } from "./use-workspace-tabs"

export function RobotsWorkspace(input: ReturnType<typeof useWorkspaceTabs>) {
  const access = useOptionalScreenAccess()
  const [archiveToolbarTarget, setArchiveToolbarTarget] = useState<HTMLDivElement | null>(null)
  const [archiveFilesToggleTarget, setArchiveFilesToggleTarget] = useState<HTMLDivElement | null>(null)
  const { isCanvasMode, workspaceTabs, activeWorkspaceTab, handleWorkspaceTabChange, hasBrowserContent, isMobileBrowserVisible, isBrowserVisible, isChatHidden, desktopToolbarRef, hasRequirementPreview, activeBrowserTab, isZipUrl, activeUrlToDisplay, selectedFilePath, iframeRef, displayedIframeUrl, desktopDeviceControlsRef, setViewportSize, viewportSize, allArtifactItems, desktopTabsWidth, desktopWorkspaceTabs, setDesktopTabsPreferredWidth, desktopLayoutToggleRef, setWorkspaceLayout, containerRef, isMobile, scale, isResuming, isInstanceStarting, latestPreviewUrl, latestSourceCodeUrl, artifacts, isActivityRobot, hasMessageBeenSent, isInstanceRunning, requirementPreviewFrameKey, setSelectedFilePath, artifactReloadCounter, theme, rawActiveUrlToDisplay, t, handleIframeLoad, iframeSrc, isPreviewHidden, viewMode, activeRobotInstance, currentSite, siteChangeKey, setHasMessageBeenSent, handleNewInstanceCreated } = input
  // The Help pane supplies the surrounding chrome. Keep its conversation on the
  // normal Robots lifecycle without nesting the instance sidebar or browser tabs.
  const embedded = input.searchParams.get('artifact') === 'true' && input.searchParams.get('help') === 'true'
  const scope = access?.verifiedWorkspaceLists
  const enabled = !!(scope && currentSite && scope.siteId === currentSite.id && access?.isReady &&
    access.canAccessNavKey('robots') && access.canAccessNavKey('aiWorkspace') && (embedded || viewMode === 'agent'))
  const source = useMcpToolCatalog(enabled, JSON.stringify([scope?.actorId, currentSite?.id]))
  const allowed = allowedWorkspaceTools(source.catalog, access, currentSite)
  if (embedded) {
    const screen = input.searchParams.get('helpScreen'), navKey = getHelpNavKey(screen)
    const guide = getEmbeddedFaq(screen)
    const switching = input.selectedInstanceId === 'new' && !!input.pendingInstanceId
    const missing = input.selectedInstanceId !== 'new' && (!currentSite?.id ||
      !activeRobotInstance || activeRobotInstance.id !== input.selectedInstanceId || activeRobotInstance.site_id !== currentSite.id)
    // An admitted or explicitly selected instance may not be in the RLS-scoped
    // list yet. Never let a follow-up start an unrelated conversation as `new`.
    if (switching || missing) return <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-sm">
      <p role="status">{switching || input.isLoadingRobots ? 'Opening conversation…' : 'This conversation is not available.'}</p>
      {!switching && !input.isLoadingRobots && <Button type="button" size="sm" variant="outline"
        onClick={() => void input.refreshRobots(currentSite?.id)}>Retry loading conversation</Button>}
    </div>
    const actions = navKey && access?.canAccessNavKey(navKey) ? [
      ...screenToolActions(navKey, allowed, guide.title), ...visibleWorkspaceActions(getWorkspaceToolActions(screen), allowed),
    ] : []
    return <WorkspaceMessagesView key={JSON.stringify([currentSite?.id, scope?.actorId, screen, siteChangeKey, input.selectedInstanceId])} className="absolute inset-0 h-full"
      activeRobotInstance={activeRobotInstance} hasTopHeaderSpace={false} assistantPane onHistoryChange={input.observeLogs}
      helpContextHint={screen === 'canvasEditor' ? 'Ask Robots a workspace question here. To work on a layer, choose Canvas selection above when available.' : undefined}
      suggestedActions={actions} guide={guide}
      onAssistantInstanceAdmitted={input.selectedInstanceId === 'new' ? id => {
        handleNewInstanceCreated(id)
        void input.refreshRobots(currentSite?.id)
      } : undefined}
      conversationContext={enabled && source.error ? <p role="status" className="text-xs text-muted-foreground">
        Tool suggestions are unavailable. <Button type="button" size="sm" variant="ghost" onClick={source.retry}>Retry</Button>
      </p> : undefined}
      startInstance={async isCurrent => {
        const next = await input.createPlaceholderInstance(isCurrent)
        if (!next || !isCurrent()) return false
        await input.refreshRobots(currentSite?.id)
        if (!isCurrent()) return false
        setHasMessageBeenSent(false)
        handleNewInstanceCreated(next.id)
        return true
      }} onMessageSent={setHasMessageBeenSent} onNewInstanceCreated={handleNewInstanceCreated} />
  }
  return (<>
      <div className={`absolute inset-0 flex flex-col min-h-0 ${isCanvasMode ? 'overflow-visible' : 'overflow-hidden'}`}>
        {!isCanvasMode && workspaceTabs.length > 1 && (
          <div
            className="absolute inset-x-0 z-30 hidden items-center px-3 py-1.5 md:flex lg:hidden"
            style={{ top: 'calc(var(--topbar-height) + var(--workspace-header-height))' }}
          >
            <Tabs
              value={activeWorkspaceTab}
              onValueChange={handleWorkspaceTabChange}
              className="w-full min-w-0"
            >
              <ResponsiveTabsList
                tabs={workspaceTabs}
                activeTab={activeWorkspaceTab}
                onTabChange={handleWorkspaceTabChange}
                className="w-auto rounded-full border border-border/40 bg-background/35 shadow-sm backdrop-blur-md supports-[backdrop-filter]:bg-background/35"
                containerClassName="justify-center"
              />
            </Tabs>
          </div>
        )}

        <div className={`flex-1 flex flex-col min-h-0 ${isCanvasMode ? 'bg-transparent' : 'bg-background'} transition-colors duration-300 ease-in-out ${isCanvasMode ? 'overflow-visible' : 'overflow-hidden'}`}>
          <div className={cn(
            "flex flex-col lg:flex-row flex-1 min-h-0",
            isCanvasMode ? "overflow-visible" : "overflow-hidden lg:pt-0",
            !isCanvasMode && workspaceTabs.length > 1 && "md:pt-[52px]",
          )}>
            {hasBrowserContent && (
              <div className={cn(
                "w-full iframe-container flex-col shrink-0 min-h-0 overflow-hidden relative",
                isMobileBrowserVisible ? "flex" : "hidden",
                isBrowserVisible ? "lg:flex" : "lg:hidden",
                isChatHidden ? "lg:w-full" : "lg:w-2/3",
              )}>
                <div className="grid grid-rows-[1fr] lg:grid-rows-[auto_1fr] m-0 bg-card absolute inset-x-0 bottom-0 top-0 md:top-[calc(var(--topbar-height)+var(--workspace-header-height))] overflow-hidden">
                  <div
                    ref={desktopToolbarRef}
                    className={cn("hidden h-11 shrink-0 lg:grid items-center gap-2 px-3 py-0 border-b border-black/5 dark:border-white/5 bg-background",
                      isZipUrl ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(33%,1fr)_auto_auto_auto]')}
                  >
                    {isZipUrl && <div ref={setArchiveFilesToggleTarget} className="flex shrink-0 items-center" />}
                    {isZipUrl || (hasRequirementPreview && activeBrowserTab.kind !== 'artifact') ? (
                      <div className="flex h-7 min-w-0 items-center gap-2 bg-black/5 dark:bg-white/10 border border-transparent rounded-full px-2.5 py-0">
                        {isZipUrl ? (
                          <>
                            <div className="flex items-center gap-1.5 flex-1 min-w-0 text-xs text-muted-foreground">
                              <Archive className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{activeUrlToDisplay.split('/').pop()?.split('?')[0] || 'source-code.zip'}</span>
                              {selectedFilePath && (
                                <>
                                  <span className="text-muted-foreground/30 mx-0.5">/</span>
                                  <span className="truncate text-foreground font-medium">{selectedFilePath}</span>
                                </>
                              )}
                            </div>
                            <button
                              onClick={() => window.open(activeUrlToDisplay, '_blank')}
                              className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                              title="Download Zip"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                            <div ref={setArchiveToolbarTarget} className="flex shrink-0 items-center" />
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                const frame = iframeRef.current
                                if (frame) frame.src = frame.src
                              }}
                              className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                              title="Refresh"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>
                            <Globe className="h-3 w-3 text-muted-foreground shrink-0 ml-1" />
                            <input
                              type="text"
                              readOnly
                              value={displayedIframeUrl}
                              className="flex-1 min-w-0 text-xs text-muted-foreground bg-transparent outline-none cursor-default"
                            />
                            <button
                              onClick={() => window.open(displayedIframeUrl, '_blank')}
                              className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                              title="Open in new tab"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="min-w-0" />
                    )}

                    <div ref={desktopDeviceControlsRef} className={cn('min-w-0', isZipUrl && 'hidden')}>
                      {activeBrowserTab.kind !== 'artifact' && !isZipUrl && hasRequirementPreview && (
                        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/10 border border-transparent rounded-full p-0.5 mx-1">
                          {([
                            ['imac', 'Desktop', Monitor],
                            ['macbook', 'Laptop', Laptop],
                            ['ipad', 'Tablet', Tablet],
                            ['iphone', 'Mobile', Smartphone],
                          ] as const).map(([size, label, Icon]) => (
                            <button
                              key={size}
                              onClick={() => setViewportSize(size)}
                              className={cn(
                                "h-6 w-8 flex items-center justify-center rounded-full transition-colors",
                                viewportSize === size
                                  ? "bg-white dark:bg-white/10 shadow-sm text-foreground"
                                  : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground",
                              )}
                              title={label}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <Tabs
                      value={allArtifactItems.find((item) => item.isActive)?.id ?? 'preview'}
                      onValueChange={handleWorkspaceTabChange}
                      className={cn('w-full min-w-0', isZipUrl && 'hidden')}
                      style={desktopTabsWidth ? { width: `${desktopTabsWidth}px` } : undefined}
                    >
                      <ResponsiveTabsList
                        tabs={desktopWorkspaceTabs}
                        activeTab={allArtifactItems.find((item) => item.isActive)?.id ?? 'preview'}
                        onTabChange={handleWorkspaceTabChange}
                        className="w-auto rounded-full !h-7 !p-0.5"
                        triggerClassName="!h-6 !px-1 !py-0 text-xs"
                        onPreferredWidthChange={setDesktopTabsPreferredWidth}
                      />
                    </Tabs>

                    <button
                      ref={desktopLayoutToggleRef}
                      onClick={() => setWorkspaceLayout(isChatHidden ? 'split' : 'preview')}
                      className="shrink-0 h-7 w-7 flex items-center justify-center rounded-full hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                      title={isChatHidden ? "Show Chat" : "Hide Chat"}
                      aria-expanded={!isChatHidden}
                      aria-label={isChatHidden ? "Show Chat" : "Hide Chat"}
                    >
                      {isChatHidden ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
                    </button>
                  </div>

                  <div ref={containerRef} className="relative overflow-hidden bg-muted/10 w-full h-full flex items-start justify-center">
                    <div
                      className="relative transition-all duration-300 shrink-0 flex flex-col"
                      style={isMobile || activeBrowserTab.kind === 'artifact' || isZipUrl ? {
                        width: '100%',
                        height: '100%',
                        backgroundColor: 'var(--background)',
                      } : {
                        width: viewportSize === 'imac' ? '1920px'
                          : viewportSize === 'macbook' ? '1440px'
                            : viewportSize === 'ipad' ? '810px'
                              : '390px',
                        transform: `scale(${scale})`,
                        transformOrigin: 'top center',
                        height: scale < 1 ? `calc(100% / ${scale})` : '100%',
                        boxShadow: '0 0 20px rgba(0,0,0,0.05)',
                        borderLeft: '1px solid var(--border)',
                        borderRight: '1px solid var(--border)',
                        backgroundColor: 'var(--background)',
                      }}
                    >
                      {(isResuming || isInstanceStarting) && !latestPreviewUrl && !latestSourceCodeUrl && artifacts.length === 0 ? (
                        <div className="absolute inset-0 flex flex-col">
                          <BrowserSkeleton />
                        </div>
                      ) : (isActivityRobot && hasMessageBeenSent && !isInstanceRunning && !latestPreviewUrl && !latestSourceCodeUrl && artifacts.length === 0) ? (
                        <div className="absolute inset-0 flex flex-col">
                          <BrowserSkeleton />
                        </div>
                      ) : (!!latestPreviewUrl || !!latestSourceCodeUrl || artifacts.length > 0) ? (
                        <div className="absolute inset-0 bg-background robot-browser-session" style={{ isolation: 'isolate', zIndex: 0 }}>
                          {isZipUrl ? (
                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-background">
                              {cloudRevisionFormat(activeUrlToDisplay) ? <CloudFilesViewer
                                key={activeRobotInstance?.id}
                                url={activeUrlToDisplay}
                                files={[...input.artifactScreens.filter(file => cloudRevisionFormat(file.url)), ...input.cloudRevisions]}
                                className="w-full h-full"
                                onFileSelect={setSelectedFilePath}
                                toolbarTarget={archiveToolbarTarget}
                                filesToggleTarget={archiveFilesToggleTarget}
                              /> : <ZipViewer
                                key={`${activeUrlToDisplay}|${requirementPreviewFrameKey}`}
                                url={activeUrlToDisplay}
                                className="w-full h-full"
                                onFileSelect={setSelectedFilePath}
                                toolbarTarget={archiveToolbarTarget}
                                filesToggleTarget={archiveFilesToggleTarget}
                              />}
                            </div>
                          ) : activeBrowserTab.kind === 'artifact' ? (
                            <iframe
                              ref={iframeRef}
                              key={`artifact-${activeBrowserTab.screen}-${artifactReloadCounter}-${theme}`}
                              src={rawActiveUrlToDisplay}
                              className="absolute inset-0 w-full h-full border-0 bg-background contained-iframe"
                              title={getScreenMetadata(activeBrowserTab.screen, t).label}
                              allowFullScreen
                              allow="fullscreen; autoplay; camera; microphone; clipboard-read; clipboard-write"
                              style={{ isolation: 'isolate' }}
                              onLoad={(e) => {
                                handleIframeLoad(e)
                              }}
                            />
                          ) : (
                            <iframe
                              ref={iframeRef}
                              key={`${activeUrlToDisplay}|${requirementPreviewFrameKey}`}
                              src={iframeSrc}
                              className="absolute inset-0 w-full h-full border-0 bg-background contained-iframe"
                              title={latestPreviewUrl ? "Preview" : "Source Code"}
                              allowFullScreen
                              allow="fullscreen; autoplay; camera; microphone; clipboard-read; clipboard-write"
                              // The sandbox attribute remains omitted for iframe compatibility.
                              // sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-downloads allow-top-navigation-by-user-activation allow-popups-to-escape-sandbox allow-presentation"
                              style={{
                                isolation: 'isolate'
                              }}
                              onLoad={(e) => {
                                handleIframeLoad(e)
                              }}
                              onError={(e) => {
                                console.error('Iframe error:', e)
                              }}
                            />
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Mobile shows one section at a time; desktop keeps the split workspace. */}
            <div className={cn(
              "w-full mx-auto min-w-0 messages-area flex-col flex-1 min-h-0",
              isCanvasMode ? "flex overflow-visible" : "overflow-hidden",
              !isCanvasMode && (isMobileBrowserVisible ? "hidden" : "flex"),
              !isCanvasMode && (isChatHidden ? "lg:hidden" : "lg:flex"),
              !isCanvasMode && (hasBrowserContent && !isPreviewHidden ? "lg:w-1/3" : "lg:w-full"),
            )}>
              <div className={`flex flex-col m-0 ${isCanvasMode ? 'bg-transparent overflow-visible' : 'bg-background overflow-hidden'} min-w-0 flex-1 min-h-0 relative`}>
                {hasBrowserContent && !isChatHidden && !isCanvasMode && (
                  <div
                    className="absolute left-0 z-20 hidden h-10 items-center px-3 pointer-events-none lg:flex"
                    style={{ top: 'calc(var(--topbar-height) + var(--workspace-header-height))' }}
                  >
                    <button
                      onClick={() => setWorkspaceLayout(isPreviewHidden ? 'split' : 'chat')}
                      className="pointer-events-auto relative -top-px mt-[7px] h-7 w-7 flex items-center justify-center rounded-full border border-black/5 dark:border-white/5 bg-background/80 shadow-sm backdrop-blur-md supports-[backdrop-filter]:bg-background/60 hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                      title={isPreviewHidden ? "Show Preview" : "Hide Preview"}
                      aria-label={isPreviewHidden ? "Show Preview" : "Hide Preview"}
                    >
                      {isPreviewHidden
                        ? <PanelLeftOpen className="h-4 w-4" />
                        : <PanelLeftClose className="h-4 w-4" />}
                    </button>
                  </div>
                )}
                {viewMode === 'imprenta' ? (
                  <div className="h-full min-h-0 absolute inset-0 flex flex-col">
                    <ImprentaPanel activeInstanceId={activeRobotInstance?.id} renderCanvasAssistant={CardWithAssistant} />
                  </div>
                ) : viewMode === 'workflow' ? (
                  <div className="h-full min-h-0 absolute inset-0 flex flex-col">
                    <WorkflowPanel activeInstanceId={activeRobotInstance?.id} />
                  </div>
                ) : (
                  <WorkspaceMessagesView
                    key={`${currentSite?.id}-${siteChangeKey}`}
                    suggestedActions={visibleWorkspaceActions(
                      ['leads', 'orders', 'controlCenter', 'assets'].flatMap(key => getWorkspaceToolActions(key).slice(0, 1)), allowed)}
                    className="h-full absolute inset-0"
                    activeRobotInstance={activeRobotInstance}
                    onHistoryChange={input.observeLogs}
                    connectorHint={robotConnectorHint(input.searchParams)}
                    createConnectorInstance={input.selectedInstanceId === 'new' && !input.isLoadingRobots && !input.isAutoCreatingInstance
                      ? async () => (await input.createPlaceholderInstance())?.id : undefined}
                    conversationContext={<RequirementRunnerCard key={`${currentSite?.id}-${activeRobotInstance?.id}`} instance={activeRobotInstance} siteId={currentSite?.id} />}
                    isBrowserVisible={hasBrowserContent}
                    hasTopHeaderSpace={!isMobile || input.searchParams.get('artifact') === 'true'}
                    onMessageSent={setHasMessageBeenSent}
                    onNewInstanceCreated={handleNewInstanceCreated}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
  </>)
}
