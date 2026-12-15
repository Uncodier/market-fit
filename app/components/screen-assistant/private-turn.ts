import { receiptSchema, uuidSchema, type CanvasReceipt } from '@/lib/canvas/contracts'
import { decodeRequestBody, readLimitedRequestBody } from '@/lib/http/read-limited-request-body'
import { sameProof, screenProofSchema } from '@/lib/canvas/screen-outcome'
import type { ScreenEnvelope } from './contract'
import { turnLocator, type TurnLocator } from './turn-reference'

const unknown = () => new Error('Outcome unconfirmed. Check status before sending again.')
export class ScreenAccessLost extends Error {
  constructor() { super('This request is no longer visible. Its outcome is unconfirmed.') }
}
export class ScreenUnconfirmed extends Error {
  constructor(status: string) {
    super(status === 'failed_after_write' ? 'The turn did not finish. A change was recorded; review the saved Canvas before editing.' :
      status === 'running' ? 'The original request is still running.' : status === 'failed' ? 'The original request did not complete.' : 'Outcome unconfirmed. Check status before sending again.')
  }
}

export class ScreenNotStarted extends Error {
  constructor(readonly status: number) { super(status === 409 ? 'The saved target changed. Review it before sending.' : 'The screen request was not started.') }
}
export type ScreenReply = { instanceId: string; replayed: boolean; text?: string; receipt?: CanvasReceipt }

/** Only this private JSON protocol can prove a screen-bound result. The ordinary
 * Robots SSE, optimistically inserted logs and model text are never receipts. */
export async function readPrivateTurn(actor: string, input: ScreenEnvelope | TurnLocator, signal: AbortSignal): Promise<ScreenReply> {
  const statusOnly = 'ref' in input
  const { ref, proof, readOnly } = statusOnly ? input : turnLocator(input)
  const response = await fetch('/api/robots/instance/assistant', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-canvas-expected-actor': actor, 'x-canvas-expected-site': ref.site_id },
    // Never serialize the locator's local proof, the original send envelope or
    // anything supplied by the currently visible selection on a status read.
    body: JSON.stringify(statusOnly ? { screen_status: true, site_id: ref.site_id, request_id: ref.request_id,
      instance_id: ref.instance_id, instance_node_id: ref.instance_node_id } : input),
  })
  const denied = [401, 403, 404].includes(response.status)
  if (response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    await response.body?.cancel(); throw denied ? new ScreenAccessLost() : unknown()
  }
  let data
  try { data = JSON.parse(decodeRequestBody(await readLimitedRequestBody(response, 128 * 1024))) }
  catch { throw denied ? new ScreenAccessLost() : unknown() }
  if (!response.ok) {
    if (!statusOnly && data?.success === false && data.execution_started === false) throw new ScreenNotStarted(response.status)
    throw denied ? new ScreenAccessLost() : unknown()
  }
  const actual = screenProofSchema.safeParse(data).data
  if (!actual || !sameProof(actual, proof) || data.request_id !== ref.request_id || !uuidSchema.safeParse(data.instance_id).success ||
    (ref.instance_id && data.instance_id !== ref.instance_id) || data.instance_node_id !== ref.instance_node_id ||
    data.card_result !== undefined || data.node_run_updated_at !== undefined) throw unknown()
  const receipt = data.receipt === undefined ? undefined : receiptSchema.safeParse(data.receipt).data
  const target = proof.resource
  if (data.receipt !== undefined && (!receipt || readOnly || target.kind === 'asset' || (target.kind === 'canvas' &&
    (receipt.canvas_id !== target.id || receipt.version < target.version || (receipt.changed && receipt.version === target.version))))) throw unknown()
  if (response.status === 202 && data.replayed === true && data.success === false && data.text === undefined &&
      ['running','unknown','failed','failed_after_write'].includes(data.status) &&
      (data.status !== 'failed_after_write' || receipt) && (data.status !== 'failed' || !receipt)) throw new ScreenUnconfirmed(data.status)
  const replayed = data.replayed === true
  if (response.status !== 200 || data.success !== true || data.status !== 'completed' ||
      (replayed ? data.text !== undefined : statusOnly || data.replayed !== undefined || typeof data.text !== 'string')) throw unknown()
  return { instanceId: data.instance_id, replayed, text: replayed ? undefined : data.text, receipt }
}