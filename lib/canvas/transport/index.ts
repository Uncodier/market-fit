import {
  commandSchema, createInputSchema, historySchema, listSchema, matchesCommand, receiptSchema, snapshotSchema,
  type CanvasCommand, type CanvasCreateInput, type CanvasListQuery, type CanvasPageQuery,
} from '../contracts'
import {
  CanvasApiError, CanvasUnknownOutcomeError, createHttp, validId, validVersion, type CanvasTransportScope,
} from './http'

export { CanvasApiError, CanvasUnknownOutcomeError, type CanvasTransportScope }
export type { CanvasReceipt, CanvasVersion, CanvasListItem, CanvasList, CanvasHistory, CanvasSnapshot, CanvasCreateInput, CanvasCommand } from '../contracts'
export const newCanvasOperationId = () => crypto.randomUUID()

const root = '/api/canvases'
const target = (id: string) => `${root}/${validId(id)}`
function queryString(input: CanvasListQuery | CanvasPageQuery): string {
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(input)) if (v !== undefined) query.set(k, String(v))
  return query.size ? `?${query}` : ''
}

/** Stateless, same-origin browser API. No cached HTML, saved drafts, tokens, or hidden writes.
 * Components with a workspace context should use the scoped factory/hook to guard tab races. */
export function createCanvasTransport(scope?: CanvasTransportScope | null) {
  const http = createHttp(scope)
  async function commandCanvas(canvasId: string, command: CanvasCommand, operationId: string) {
    const id = validId(canvasId)
    const input = commandSchema.safeParse(command)
    if (!input.success) throw new CanvasApiError('invalid_input')
    const receipt = await http.mutate(`${target(id)}/commands`, input.data, operationId)
    if (!matchesCommand(receipt, input.data, id)) throw new CanvasUnknownOutcomeError(operationId)
    return receipt
  }
  return {
    newCanvasOperationId,
    listCanvases: (input: CanvasListQuery = {}, signal?: AbortSignal) => http.read(`${root}${queryString(input)}`, listSchema, signal),
    async getCanvas(canvasId: string, version?: number, signal?: AbortSignal) {
      const id = validId(canvasId)
      const snapshot = await http.read(`${target(id)}${version === undefined ? '' : `?version=${validVersion(version)}`}`, snapshotSchema, signal)
      if (snapshot.id !== id || snapshot.version !== (version ?? snapshot.head_version)) throw new CanvasApiError('unavailable')
      return snapshot
    },
    listCanvasVersions: (canvasId: string, input: CanvasPageQuery = {}, signal?: AbortSignal) =>
      http.read(`${target(canvasId)}/versions${queryString(input)}`, historySchema, signal),
    async createCanvas(input: CanvasCreateInput, operationId: string) {
      const parsed = createInputSchema.safeParse(input)
      if (!parsed.success) throw new CanvasApiError('invalid_input')
      const receipt = await http.mutate(root, { action: 'create', ...parsed.data }, operationId)
      if (!matchesCommand(receipt, { action: 'create' })) throw new CanvasUnknownOutcomeError(operationId)
      return receipt
    },
    commandCanvas,
    cloneCanvas: (canvasId: string, version: number, title: string, operationId: string) =>
      commandCanvas(canvasId, { action: 'clone_version', version, title }, operationId),
    async getCanvasOperation(operationId: string, signal?: AbortSignal) {
      try { return await http.read(`${root}/operations/${validId(operationId)}`, receiptSchema, signal) }
      catch (error) {
        // Missing/invisible is NEVER evidence that a new operation ID is safe to use.
        if (error instanceof CanvasApiError && error.code === 'not_found') return null
        throw error
      }
    },
  }
}
export type CanvasTransport = ReturnType<typeof createCanvasTransport>
export const {
  listCanvases, getCanvas, listCanvasVersions, createCanvas, commandCanvas, cloneCanvas, getCanvasOperation,
} = createCanvasTransport()