'use client'

import type { ImprentaCanvasAssistantHost } from '../agents/imprenta-panel/canvas-assistant-host'
import { ScreenWithAssistant } from './ScreenWithAssistant'
import { useScreenAssistantAccess } from './use-screen-assistant-access'

export function CardWithAssistant(host: ImprentaCanvasAssistantHost) {
  const scope = useScreenAssistantAccess('contentCreator'), selection = host.selection
  const matches = selection?.hint.screen_key === 'contentCreator' && selection.hint.resource.kind === 'canvas' && selection.hint.resource.id === host.canvasId
  return <ScreenWithAssistant local adapter={host.enabled && host.detail === 'full' && matches && scope?.actorId === host.actorId && scope.siteId === host.siteId ? {
    binding: { ...scope, screen: 'contentCreator', resourceId: host.canvasId, readOnly: host.readOnly || selection.readOnly,
      pinnedVersion: host.readOnly && selection.hint.resource.kind === 'canvas' ? selection.hint.resource.version : undefined,
      instanceId: host.instanceId, nodeId: host.instanceNodeId },
    selection, freezeBeforeSend: host.freezeBeforeSend, onReceipt: host.onReceipt,
  } : null}>{host.children}</ScreenWithAssistant>
}