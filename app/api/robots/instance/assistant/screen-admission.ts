import 'server-only'
import { z } from 'zod'
import { withVerifiedSite, type VerifiedSite } from '@/lib/canvas/api/server'
import { canvasRpc, projectSnapshot } from '@/lib/canvas/api/rpc'
import { canvasTarget, CANVAS_NODE } from '@/lib/canvas/node-binding'
import { parseScreenContextHint, type ScreenContextHint } from '@/lib/canvas/screen-context'
import { expectedProof, screenRefSchema, type ScreenProof, type ScreenRef } from '@/lib/canvas/screen-outcome'
import { resolveCanvasSelection } from '@/lib/canvas/resolve-selection'
import { allowedHost, visibleAssets, visibleCard, type CardRow } from './screen-access'

const statusEnvelope = screenRefSchema.extend({ screen_status: z.literal(true) }).strict()
const sendEnvelope = screenRefSchema.extend({ message: z.string().min(1).max(16000).refine(s => !!s.trim()),
  screen_read_only: z.literal(true).optional(), screen_intent: z.literal('run').optional(), screen_context: z.unknown().optional(),
  collection_context: z.object({schema_version:z.literal(1),screen_key:z.literal('canvases')}).strict().optional(),
}).strict()
type Send = Omit<z.infer<typeof sendEnvelope>, 'screen_context' | 'screen_intent'> & { screen_context?: ScreenContextHint; node_run_updated_at?: string }
export type ScreenAdmission = { access: VerifiedSite; authorization: string; body: ScreenRef | Send; statusOnly: boolean;
  proof?: ScreenProof; runNode?: CardRow; assets: string[]; readOnly: boolean; reconcileCard: boolean }
export const screenError = (status: number, message: string, started = false) => Response.json({ success: false,
  execution_started: started, error: { message } }, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function authorizeScreen(request: Request, raw: Record<string, unknown>): Promise<Response | ScreenAdmission> {
  const statusOnly = 'screen_status' in raw
  const deny = (status: number, message = 'Screen assistant unavailable.') => screenError(status, message, statusOnly)
  if (request.headers.has('x-api-key') || !request.headers.get('origin')) return deny(403, 'Interactive session required.')
  const parsed = statusOnly ? statusEnvelope.safeParse(raw) : sendEnvelope.safeParse(raw)
  if (!parsed.success) return deny(400, 'Invalid screen request.')
  const ref = screenRefSchema.parse(parsed.data)
  if (ref.instance_node_id && !ref.instance_id) return deny(400, 'Invalid instance binding.')
  const cardHeader = request.headers.get('x-canvas-reconcile-card')
  if (cardHeader !== null && (cardHeader !== '1' || !statusOnly || !ref.instance_node_id)) return deny(400, 'Invalid reconciliation request.')
  const send = 'message' in parsed.data ? parsed.data : undefined
  let hint: ScreenContextHint | undefined
  if (send) {
    if ((send.screen_context !== undefined) === !!send.collection_context) return deny(400, 'Specify exactly one screen binding.')
    try { if (send.screen_context !== undefined) hint = parseScreenContextHint(send.screen_context) } catch { return deny(400, 'Invalid object selection.') }
    if (!hint || hint.screen_key === 'canvases') return deny(400, 'Use the ordinary assistant with a resource selector.')
    const embedded = hint.screen_key === 'contentCreator'
    if (embedded !== !!ref.instance_node_id || (send.screen_intent && (!embedded || send.screen_read_only))) return deny(400, 'Invalid host binding.')
  }
  const proof = send ? expectedProof(ref.site_id, hint) : undefined
  const assets = [...new Set([...(hint?.selection ?? []).flatMap(r => r.kind === 'asset' ? [r.id] : []),
    ...(hint?.resource.kind === 'asset' ? [hint.resource.id] : [])])]
  let admitted: ScreenAdmission | undefined
  const checked = await withVerifiedSite(request, async access => {
    if (access.siteId !== ref.site_id || request.headers.get('x-canvas-expected-actor') !== access.userId ||
        request.headers.get('x-canvas-expected-site') !== access.siteId || !await allowedHost(access, ref.instance_id, proof, assets)) return deny(403)
    const { db, siteId } = access
    let authorization = request.headers.get('authorization')
    if (!authorization) {
      const { data: { session }, error } = await db.auth.getSession()
      if (error || !session?.access_token || session.user.id !== access.userId) return deny(401, 'Interactive session required.')
      authorization = `Bearer ${session.access_token}`
    }
    let runNode: CardRow | undefined
    if (ref.instance_node_id) {
      const node = await visibleCard(access, ref)
      if (!node) return deny(404, 'Node unavailable.')
      if (send) {
        const target = canvasTarget(node.settings?.canvas_target)
        if (node.type !== CANVAS_NODE || !target || hint?.resource.kind !== 'canvas' ||
          target.canvas_id !== hint.resource.id || target.base_version !== hint.resource.version) return deny(409, 'The card target changed.')
        if (send.screen_intent) {
          if (!node.updated_at || !['pending','failed'].includes(node.status) || !node.result || Object.keys(node.result).length ||
            node.prompt?.text !== send.message) return deny(409, 'The saved card changed. Review it before running.')
          runNode = node
        }
      }
    }
    let readOnly = send?.screen_read_only === true
    if (hint?.resource.kind === 'canvas') {
      const { id, version } = hint.resource
      const data = await canvasRpc(access, 'canvas_snapshot', { p_site_id: siteId, p_canvas_id: id, p_version: version })
      const snap = projectSnapshot(data, id, version)
      if (snap.archived_at) return deny(404, 'Canvas unavailable.')
      if (!readOnly && snap.head_version !== version) return deny(409, 'The Canvas changed. Review the new revision.')
      readOnly ||= !snap.permissions.restore
      if (runNode && readOnly) return deny(403, 'This Canvas is read-only.')
      try { resolveCanvasSelection(hint, snap.html, snap.duration_ms) } catch { return deny(409, 'Select the object again.') }
    } else if (hint) readOnly = true
    if (!await visibleAssets(access, assets)) return deny(404, 'Selected asset unavailable.')
    // Status forwards only the actor-scoped locator. No screen hints, prompt, overrides,
    // inferred current card target, run owner, model work, or stored private answer.
    const body: ScreenRef | Send = send ? { ...ref, message: send.message, ...(hint && { screen_context: hint }),
      ...(send.collection_context && { collection_context: send.collection_context }), ...(readOnly && { screen_read_only: true }),
      ...(runNode && { node_run_updated_at: runNode.updated_at }) } : ref
    admitted = { access, authorization, body, proof, assets, runNode, statusOnly, readOnly, reconcileCard: cardHeader === '1' }
    return new Response(null, { status: 204 })
  })
  if (!admitted) return deny(checked.status === 204 ? 503 : checked.status, checked.status === 409 ? 'The saved card or selection changed. Review it before running.' : undefined)
  return admitted
}