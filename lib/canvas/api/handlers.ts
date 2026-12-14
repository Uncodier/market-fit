import 'server-only'
import { matchesCommand } from '../contracts'
import { attestBindings } from '../media/attestation'
import { resolveBindingChallenge } from '../media/binding-challenge'
import { CanvasHttpError, canvasJson, fail, requireUuid, requireVersion, withCanvasAccess } from './server'
import { decodeCursor, pageLimit, queryParams, readCommand } from './input'
import { canvasRpc, projectHistory, projectList, projectSnapshot, savedReceipt } from './rpc'

type CanvasRoute = { params: Promise<{ canvasId: string }> }

export function listRoute(request: Request) {
  return withCanvasAccess(request, async access => {
    const q = queryParams(request, ['query', 'status', 'cursor', 'limit'])
    const query = (q.get('query') ?? '').trim()
    const status = q.get('status') ?? 'active'
    if (query.length > 400 || [...query].length > 200 || query.includes('\0') || (status !== 'active' && status !== 'archived')) fail('invalid_input')
    const before = decodeCursor(q.get('cursor'))
    const data = await canvasRpc(access, 'canvas_collection', { p_site_id: access.siteId, p_query: query, p_status: status,
      p_limit: pageLimit(q.get('limit')), p_before_id: before?.id ?? null, p_before_updated_at: before?.updated_at ?? null })
    return canvasJson(projectList(data))
  })
}

export function snapshotRoute(request: Request, context: CanvasRoute) {
  return withCanvasAccess(request, async access => {
    const canvasId = requireUuid((await context.params).canvasId)
    const q = queryParams(request, ['version'])
    const version = q.has('version') ? requireVersion(q.get('version')) : null
    const data = await canvasRpc(access, 'canvas_snapshot', { p_site_id: access.siteId, p_canvas_id: canvasId, p_version: version })
    return canvasJson(projectSnapshot(data, canvasId, version))
  })
}

export function historyRoute(request: Request, context: CanvasRoute) {
  return withCanvasAccess(request, async access => {
    const q = queryParams(request, ['cursor', 'limit'])
    const data = await canvasRpc(access, 'canvas_history', { p_site_id: access.siteId, p_canvas_id: requireUuid((await context.params).canvasId),
      p_before_version: q.has('cursor') ? requireVersion(q.get('cursor')) : null, p_limit: pageLimit(q.get('limit')) })
    return canvasJson(projectHistory(data))
  })
}

function mutationRoute(request: Request, context?: CanvasRoute) {
  return withCanvasAccess(request, async access => {
    const canvasId = context ? requireUuid((await context.params).canvasId) : undefined
    const { operationId, command } = await readCommand(request, canvasId)
    // After dispatch a thrown exception/503 is ambiguous; do not report a non-save.
    try {
      const dispatch = () => canvasRpc(access, 'canvas_command', { p_site_id: access.siteId, p_operation_id: operationId, p_command: command })
      let data = await dispatch()
      // A challenge is NOT a receipt. Do not return its source to the browser,
      // change the operation key, or locally rebase a patch onto a new head.
      const prepared = await resolveBindingChallenge(data, { actor: access.userId, site: access.siteId, operation: operationId }, attestBindings)
      if (prepared) data = await dispatch()
      const receipt = savedReceipt(data)
      if (!matchesCommand(receipt, command, canvasId)) fail('unknown_outcome')
      return canvasJson(receipt, command.action === 'create' || command.action === 'clone_version' ? 201 : 200)
    } catch (error) {
      if (error instanceof CanvasHttpError && error.status < 500) throw error
      return fail('unknown_outcome')
    }
  })
}
// Don't let the framework's context argument turn collection create into a targeted command.
export const createRoute = (request: Request) => mutationRoute(request)
export const commandRoute = (request: Request, context: CanvasRoute) => mutationRoute(request, context)

export function operationRoute(request: Request, context: { params: Promise<{ operationId: string }> }) {
  return withCanvasAccess(request, async access => {
    queryParams(request, [])
    const operationId = requireUuid((await context.params).operationId)
    const data = await canvasRpc(access, 'canvas_operation', { p_site_id: access.siteId, p_operation_id: operationId })
    return canvasJson(savedReceipt(data))
  })
}