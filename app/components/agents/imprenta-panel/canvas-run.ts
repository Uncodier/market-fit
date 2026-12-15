import { z } from 'zod'
import type { ScreenContextHint } from '@/lib/canvas/screen-context'
import { receiptSchema, uuidSchema, versionSchema, timestampSchema } from '@/lib/canvas/contracts'
import { sameProof, screenProofSchema } from '@/lib/canvas/screen-outcome'
import { readLimitedRequestBody, decodeRequestBody } from '@/lib/http/read-limited-request-body'

type NodeRef = { site_id: string; instance_id: string; instance_node_id: string; request_id: string }
export type RunInput = NodeRef & { message: string; screen_context: ScreenContextHint }
const locator = z.object({ request_id: uuidSchema, canvas_id: uuidSchema, base_version: versionSchema }).strict()
export type RunLocator = z.infer<typeof locator>
export class CanvasRunUnknown extends Error {
  constructor() { super('The outcome is unconfirmed. Check run status before starting another run.') }
}

// The key binds the opaque locator to its original tab/actor/site/instance/card. Store
// no prompt, source, selection, answer, token or result; storage is never authority.
export function readRunLocator(key: string): RunLocator | string | null {
  const raw = sessionStorage.getItem(key)
  if (raw === null) return null
  if (uuidSchema.safeParse(raw).success) return raw // old request-only locator
  try { return locator.parse(JSON.parse(raw)) } catch { throw new CanvasRunUnknown() }
}

export type RunCheck = NodeRef & { original: RunLocator | string }
/** A status lookup is a separate reference-only operation. A 202, partial tool effect,
 * success without durable completion, or receipt without a successful node CAS never
 * becomes a card result. No retries and no shared conversation log reads. */
export async function runCanvasCard(input: RunInput | RunCheck, actor: string) {
  const { site_id, instance_id, instance_node_id, request_id } = input
  const ref = { site_id, instance_id, instance_node_id, request_id }, statusOnly = 'original' in input
  let response: Response, data
  try {
    response = await fetch('/api/robots/instance/assistant', { method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      signal: AbortSignal.timeout(statusOnly ? 20_000 : 215_000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-canvas-expected-actor': actor, 'x-canvas-expected-site': site_id,
        ...(statusOnly && { 'x-canvas-reconcile-card':'1' }) },
      body: JSON.stringify(statusOnly ? { ...ref, screen_status: true } : { ...input, screen_intent: 'run' }) })
    if (response.headers.get('content-type')?.split(';')[0] !== 'application/json') { await response.body?.cancel(); throw new CanvasRunUnknown() }
    data = JSON.parse(decodeRequestBody(await readLimitedRequestBody(response, 128 * 1024)))
  } catch { throw new CanvasRunUnknown() }
  if (!statusOnly && !response.ok && data?.success === false && data.execution_started === false) throw new Error(data.error?.message || 'Run was not started.')
  if (response.status !== 200 || data?.success !== true || data.status !== 'completed' || data.request_id !== request_id ||
    data.instance_id !== instance_id || data.instance_node_id !== instance_node_id || !timestampSchema.safeParse(data.node_run_updated_at).success ||
    (data.replayed === true ? data.text !== undefined : statusOnly || data.replayed !== undefined || typeof data.text !== 'string')) throw new CanvasRunUnknown()
  const proof = screenProofSchema.safeParse(data).data
  if (!proof || proof.screen_key !== 'contentCreator' || proof.resource.kind !== 'canvas') throw new CanvasRunUnknown()
  const original = statusOnly ? typeof input.original === 'string' ? null : { kind:'canvas' as const, id:input.original.canvas_id,version:input.original.base_version }
    : input.screen_context.resource
  if (original && !sameProof(proof, { screen_key: 'contentCreator', resource: original })) throw new CanvasRunUnknown()
  const receipt = data.receipt === undefined ? undefined : receiptSchema.safeParse(data.receipt).data
  if ((!receipt && data.card_result !== undefined) || data.receipt !== undefined && (!receipt || receipt.canvas_id !== proof.resource.id || receipt.version < proof.resource.version ||
    (receipt.changed && receipt.version === proof.resource.version) || !['recorded', 'superseded'].includes(data.card_result))) throw new CanvasRunUnknown()
  return { text: data.replayed === true ? '' : data.text as string, resource: proof.resource,
    receipt: data.card_result === 'recorded' ? receipt : undefined, superseded: data.card_result === 'superseded' }
}