import { parseScreenContextHint, type ScreenContextHint } from '@/lib/canvas/screen-context'
import { uuidSchema, type CanvasReceipt } from '@/lib/canvas/contracts'

export type ScreenSelection = { hint: ScreenContextHint; label: string | null }
export interface ScreenBinding {
  actorId: string
  siteId: string
  screen: ScreenContextHint['screen_key']
  resourceId: string | null // null only on the Canvas collection
  pinnedVersion?: number
  readOnly?: boolean
  instanceId?: string
  nodeId?: string
}

/** The host publishes its live projection as a prop, not a global selection store.
 * freezeBeforeSend samples synchronously, then awaits that host's save barrier. */
export interface ScreenAssistantAdapter {
  binding: ScreenBinding
  selection: ScreenSelection | null
  freezeBeforeSend: () => Promise<ScreenSelection | null>
  onReceipt?: (receipt: CanvasReceipt, expectedBaseVersion?: number) => void
}

export function bindingKey(b: ScreenBinding) {
  return JSON.stringify([b.actorId, b.siteId, b.screen, b.resourceId, b.pinnedVersion, !!b.readOnly, b.instanceId, b.nodeId])
}

export type ScreenEnvelope = {
  site_id: string; message: string; request_id: string; instance_id?: string; instance_node_id?: string
  screen_read_only?: true; screen_context?: ScreenContextHint
  collection_context?: { schema_version: 1; screen_key: 'canvases' }
}

export function freezeEnvelope(binding: ScreenBinding, selection: ScreenSelection | null, message: string,
  instanceId: string | undefined, dismissed: boolean): ScreenEnvelope {
  if (!message.trim() || message.length > 16000) throw new Error('Enter a message of up to 16,000 characters.')
  for (const id of [binding.actorId, binding.siteId, instanceId, binding.instanceId, binding.nodeId]) {
    if (id !== undefined && !uuidSchema.safeParse(id).success) throw new Error('Assistant binding unavailable.')
  }
  if ((binding.screen === 'contentCreator') !== !!binding.nodeId || (binding.nodeId && !binding.instanceId) ||
    (binding.instanceId && binding.instanceId !== instanceId)) throw new Error('Assistant binding changed.')
  const base = { site_id: binding.siteId, message, request_id: crypto.randomUUID(),
    ...(instanceId && { instance_id: instanceId }), ...(binding.nodeId && { instance_node_id: binding.nodeId }) }
  if (!selection && binding.resourceId === null && binding.screen === 'canvases') {
    return { ...base, collection_context: { schema_version: 1, screen_key: 'canvases' } }
  }
  const hint = parseScreenContextHint(selection?.hint)
  if (hint.screen_key !== binding.screen || hint.resource.id !== binding.resourceId ||
    (binding.pinnedVersion !== undefined && (hint.resource.kind !== 'canvas' || hint.resource.version !== binding.pinnedVersion))) {
    throw new Error('The screen changed. Select the object again.')
  }
  return { ...base, ...((binding.readOnly || binding.pinnedVersion !== undefined || binding.screen === 'assets') && { screen_read_only: true }),
    screen_context: dismissed ? { ...hint, selection: [], view: { mode: hint.view.mode } } : hint }
}