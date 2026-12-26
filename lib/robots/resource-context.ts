import { validCanvasContext } from '@/lib/canvas/ask-resource'

const selectors = new Map<string, (value: unknown) => boolean>([['canvas', validCanvasContext]])

export function validResourceRequest(body: Record<string, unknown>, service: boolean) {
  if ('canvas_hint' in body) return false
  if (!('resource_context' in body)) return true
  if (service || ['connector_id_hint', 'instance_node_id', 'screen_context', 'screen_intent', 'screen_read_only',
    'screen_status', 'collection_context'].some(key => key in body)) return false
  const target = body.resource_context
  if (!target || typeof target !== 'object' || !('type' in target) || typeof target.type !== 'string') return false
  return new TextEncoder().encode(JSON.stringify(target)).length <= 4096 && selectors.get(target.type)?.(target) === true
}
