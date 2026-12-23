import 'server-only'
import { readLimitedRequestBody, decodeRequestBody } from '@/lib/http/read-limited-request-body'
import { receiptSchema, uuidSchema, timestampSchema, type CanvasReceipt } from '@/lib/canvas/contracts'
import { CANVAS_NODE, canvasResult, canvasTarget } from '@/lib/canvas/node-binding'
import { screenProofSchema, sameProof } from '@/lib/canvas/screen-outcome'
import { canvasAssistantError } from '@/lib/canvas/assistant-error'
import { screenError, type ScreenAdmission } from './screen-admission'
import { allowedHost, visibleAssets, visibleCard, visibleRevision, type CardRow } from './screen-access'

function alreadyRecorded(node: CardRow, receipt: CanvasReceipt) {
  const target = canvasTarget(node.settings?.canvas_target), result = canvasResult(node.result?.canvas)
  return node.type === CANVAS_NODE && node.status === 'completed' && target?.canvas_id === receipt.canvas_id &&
    target.base_version === receipt.version && result?.canvas_id === receipt.canvas_id && result.version === receipt.version
}

/** The API's Run-only clock is durable admission evidence; the DB advances it even on
 * change-away-and-back. Neither a pane receipt nor the node's *current* clock substitutes. */
async function recordResult(admission: ScreenAdmission, node: CardRow, clock: string, base: number, receipt: CanvasReceipt) {
  if (alreadyRecorded(node, receipt)) return 'recorded' as const
  const target = canvasTarget(node.settings?.canvas_target)
  if (node.type !== CANVAS_NODE || node.updated_at !== clock || !['pending', 'failed'].includes(node.status) ||
      !node.result || Object.keys(node.result).length || target?.canvas_id !== receipt.canvas_id || target.base_version !== base) return 'superseded' as const
  const canvas = { canvas_id: receipt.canvas_id, version: receipt.version }
  const { db, siteId } = admission.access
  const { data, error } = await db.from('instance_nodes').update({ result: { canvas }, status: 'completed',
    settings: { ...node.settings, canvas_target: { canvas_id: canvas.canvas_id, base_version: canvas.version } } })
    .eq('id', node.id).eq('site_id', siteId).eq('instance_id', node.instance_id).eq('type', CANVAS_NODE)
    .eq('updated_at', clock).eq('status', node.status).eq('settings', JSON.stringify(node.settings))
    .eq('result', '{}').eq('prompt', JSON.stringify(node.prompt)).select('id').maybeSingle()
  // A policy-filtered update or lost acknowledgement is not success. On the next
  // explicit reference lookup a concurrent/already committed exact result is recognized.
  return !error && data?.id === node.id ? 'recorded' as const : null
}

/** The scoped upstream releases a terminal only after a fresh actor/host/source check and
 * MAC-verified durable observation. Locally recheck visibility even for text-only replies.
 * Always project a new DTO. Never replay historical model text, prompts or tool metadata. */
export async function finishScreen(admission: ScreenAdmission, upstream: Response) {
  const { body, access, runNode, statusOnly } = admission
  const unknown = () => screenError(502, 'The outcome is unconfirmed. Check the original request status.', true)
  const denied = () => screenError(403, 'Screen assistant unavailable.', true)
  if (upstream.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    await upstream.body?.cancel(); return unknown()
  }
  let result
  try { result = JSON.parse(decodeRequestBody(await readLimitedRequestBody(upstream, 128 * 1024))) } catch { return unknown() }
  if (!upstream.ok) {
    const notStarted = !statusOnly && result?.success === false && result.execution_started === false
    const diagnostic = admission.proof?.resource.kind !== 'asset' && canvasAssistantError(result?.error)
    if (diagnostic) return screenError(upstream.status, diagnostic.message, !notStarted)
    return screenError(upstream.status, notStarted ? 'Screen request was not started.' : 'The outcome is unconfirmed. Check the original request status.', !notStarted)
  }
  const proof = screenProofSchema.safeParse(result).data
  if (!proof || (admission.proof && !sameProof(proof, admission.proof)) ||
    result.request_id !== body.request_id || !uuidSchema.safeParse(result.instance_id).success ||
    (body.instance_id && result.instance_id !== body.instance_id) || result.instance_node_id !== body.instance_node_id ||
    (proof.screen_key === 'contentCreator') !== !!body.instance_node_id ||
    (proof.resource.kind === 'collection' && proof.resource.id !== access.siteId)) return unknown()
  const clock = result.node_run_updated_at, replay = result.replayed === true
  if ((clock !== undefined && (!timestampSchema.safeParse(clock).success || !body.instance_node_id)) ||
    (!statusOnly && clock !== runNode?.updated_at) || (admission.reconcileCard && !clock)) return unknown()
  const complete = upstream.status === 200 && result.status === 'completed' && result.success === true
  if (complete) {
    if (replay ? result.text !== undefined : (statusOnly || result.replayed !== undefined || typeof result.text !== 'string' || result.text.length > 16_000)) return unknown()
  } else if (upstream.status !== 202 || !replay || result.success !== false || result.text !== undefined ||
    !['running','failed','unknown','failed_after_write'].includes(result.status)) return unknown()
  const receipt = result.receipt === undefined ? undefined : receiptSchema.safeParse(result.receipt).data
  const resource = proof.resource
  if ((result.status === 'failed_after_write' && !receipt) || (result.status === 'failed' && receipt) ||
    (result.receipt !== undefined && (!receipt || admission.readOnly || resource.kind === 'asset' ||
      (resource.kind === 'canvas' && (receipt.canvas_id !== resource.id || receipt.version < resource.version ||
        (receipt.changed && receipt.version === resource.version)))))) return unknown()
  const assets = resource.kind === 'asset' ? [resource.id] : admission.assets
  if (!await allowedHost(access, result.instance_id, proof, assets) || !await visibleAssets(access, assets) ||
    (resource.kind === 'canvas' && !await visibleRevision(access, resource.id, resource.version)) ||
    (receipt && !await visibleRevision(access, receipt.canvas_id, receipt.version))) return denied()
  const node = body.instance_node_id ? await visibleCard(access, body) : null
  if (body.instance_node_id && !node) return denied()
  let cardResult
  if (complete && receipt && clock && node && resource.kind === 'canvas' && (runNode || admission.reconcileCard)) {
    cardResult = await recordResult(admission, node, clock, resource.version, receipt)
    if (!cardResult) return unknown()
  }
  return Response.json({ success: complete, status: result.status, ...(replay ? { replayed: true } : { text: result.text }),
    request_id: body.request_id, instance_id: result.instance_id, ...(body.instance_node_id && { instance_node_id: body.instance_node_id }),
    ...proof, ...(clock && { node_run_updated_at: clock }), ...(cardResult && { card_result: cardResult }), ...(receipt && { receipt }) },
  { status: upstream.status, headers: { 'Cache-Control': 'private, no-store' } })
}