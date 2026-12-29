import { privateReply } from '@/lib/robots/private-reply'
import { receiptSchema, type CanvasReceipt } from '@/lib/canvas/contracts'
import { parseScreenContextHint, type ScreenObjectRef } from '@/lib/canvas/screen-context'
import type { CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'

export type CanvasHint = {
  video_layer?: string
  omit_selection?: true
  canvas_id: string; version: number; read_only: boolean; selection: ScreenObjectRef[]; playhead_ms?: number
}

// The iframe carries a callback, not a snapshot. Nothing is put in a URL, storage,
// context prompt or queue. This same-origin UI binding does not authorize an operation.
export type CanvasChatHost = {
  prepare(): Promise<CanvasHint | undefined>
  current(hint?: CanvasHint): boolean
  receive?(receipt: CanvasReceipt): void
}
export type CanvasChatFrame = HTMLIFrameElement & { canvasChatHost?: CanvasChatHost }

/** Snapshot one live frame binding at submit. Replacing the parent editor, even with
 * the same ID, or navigating/changing actors while its save is pending retires it. */
export function bindCanvasChat(frame: CanvasChatFrame | null, valid: () => boolean, editor: boolean): CanvasChatHost {
  const bound = frame?.canvasChatHost
  const attached = () => !!frame?.isConnected && valid() && frame.canvasChatHost === bound
  return {
    async prepare() {
      if (!attached() || (editor && !bound)) throw Error('Canvas context is unavailable. Reopen Help to try again.')
      const hint = await bound?.prepare()
      if (!attached()) throw Error('The editor changed before sending.')
      return hint
    },
    current: hint => attached() && (bound?.current(hint) ?? !editor),
    receive: receipt => { if (attached()) bound?.receive?.(receipt) },
  }
}

export async function prepareEditorHint(editor: CanvasEditorHandle | null, id: string, pinned?: number, omitSelection = false,
  transcription = false): Promise<CanvasHint> {
  const selection = editor?.getSelection()
  if (!editor || !selection) throw Error('The Canvas is not ready. Check the editor before sending.')
  const saved = await editor.flushSelection(selection)
  const { resource, selection: refs, view, screen_key } = parseScreenContextHint(saved.hint)
  if (screen_key !== 'canvases' || resource.kind !== 'canvas' || resource.id !== id || (pinned !== undefined && pinned !== resource.version)) {
    throw Error('The Canvas changed. Check the revision before sending.')
  }
  // Legacy HTML may use a URL or markup as an element ID. Never transfer it to chat.
  const safeId = /^[a-z\d_][a-z\d_.:-]{0,127}$/i
  if (!omitSelection && refs.some(ref => ('id' in ref && !safeId.test(ref.id)) || ('layer_id' in ref && !safeId.test(ref.layer_id)))) {
    throw Error('This object cannot be referenced safely. Omit the selection before sending.')
  }
  const read_only = pinned !== undefined || saved.readOnly !== false
  // An eligible layer is only a selector. The editor never interprets the message or requests a charge.
  const layer = transcription && !read_only && !omitSelection && saved.video?.layer
  return { canvas_id: resource.id, version: resource.version, read_only,
    ...(omitSelection && { omit_selection: true as const }),
    ...(layer && /^[A-Za-z0-9_-]{1,128}$/.test(layer) && { video_layer: layer }),
    selection: omitSelection ? [] : refs, ...(!omitSelection && view.playhead_ms !== undefined && { playhead_ms: view.playhead_ms }) }
}

export type CanvasReply = { instanceId: string; requestId: string; userLogId?: string; text: string; receipt?: CanvasReceipt; persisted?: boolean }
export function canvasReply(data: unknown, requestId: string, admitted?: { instanceId: string; userLogId: string },
  hint?: CanvasHint): CanvasReply | undefined {
  return privateReply(data, requestId, admitted, raw => {
    const receipt = receiptSchema.safeParse(raw).data
    if (hint && raw != null && (!receipt || hint.read_only || receipt.canvas_id !== hint.canvas_id ||
        receipt.version !== hint.version + (receipt.changed ? 1 : 0))) return false
    return receipt
  })
}
