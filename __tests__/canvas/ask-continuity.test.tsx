import { randomUUID } from 'node:crypto'
import { ReadableStream } from 'node:stream/web'
import { TextDecoder, TextEncoder } from 'node:util'
import { act, render, renderHook, screen } from '@testing-library/react'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import { CanvasEditorAssistant } from '@/app/components/screen-assistant/CanvasEditorAssistant'
import { withCanvasReplies } from '@/app/components/simple-messages-view/canvas-reply-rows'
import { useCanvasReplies } from '@/app/components/simple-messages-view/hooks/use-canvas-replies'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import { bindCanvasChat, type CanvasChatFrame } from '@/app/robots/canvas-chat-context'

const actor = randomUUID(), site = randomUUID(), instance = randomUUID(), canvas = randomUUID()
const toast = jest.fn(), from = jest.fn(), http = jest.fn()
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: site } }) }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({
  isReady: true, verifiedWorkspaceLists: { actorId: actor, siteId: site }, canAccessNavKey: () => true,
  canvasFeatures: { editor: true, assistant: true, transcription: true },
}) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from, auth: {
  getSession: async () => ({ data: { session: { access_token: 'test-only', user: { id: actor } } } }),
} }) }))
jest.mock('@/app/services/context-service', () => ({ contextService: { getContextData: async () => ({ records: [] }) } }))

beforeAll(() => { Object.assign(globalThis, { TextDecoder, TextEncoder, fetch: http }) })
beforeEach(() => { jest.clearAllMocks(); http.mockReset(); sessionStorage.clear(); localStorage.clear() })

function sse(type: string, payload: object) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`
}
function stream(...frames: string[]) {
  http.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: new ReadableStream({ start(controller) {
      for (const frame of frames) controller.enqueue(Buffer.from(frame))
      controller.close()
    } }),
  })
}
function json(status: number, data: object) {
  http.mockResolvedValueOnce({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(data) })
}
const address = () => ({ instance_id: instance, user_log_id: randomUUID() })
const accepted = (ids: ReturnType<typeof address>) => sse('accepted', { success: true, ...ids })
const completed = (ids: ReturnType<typeof address>, extra: object) => sse('completed', {
  success: true, data: { ...ids, resource_private: true, resource_outcome: 'completed', execution_status: 'conversation_completed',
    assistant_response: 'Private answer', ...extra },
})
const receipt = (version = 8, id = canvas, changed = true) => ({
  saved: true, changed, canvas_id: id, version, editor_path: `/canvas/${id}?version=${version}`,
})
const hostScreen = { key: 'canvasEditor', title: 'Canvas editor' }
const selectedContext = { leads: [], contents: [], requirements: [], tasks: [], campaigns: [], quotations: [], deals: [], records: [] }

// The real editor binding and Robots hooks meet at the same frame callback as in Help.
function conversation(pinned?: number) {
  const selection: CanvasEditorSelection = { label: 'Private label', readOnly: false, hint: {
    schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id: canvas, version: 7 },
    selection: [], view: { mode: 'design', playhead_ms: 1250 },
  } }
  const receiveReceipt = jest.fn(), flushSelection = jest.fn(async () => selection)
  const editor: CanvasEditorHandle = { getSelection: () => selection, isDirty: () => false, flushSelection, receiveReceipt,
    clearSelection: jest.fn(), discard: jest.fn(), flush: jest.fn() }
  render(<CanvasEditorAssistant editorRef={{ current: editor }} canvasId={canvas} version={pinned}
    owner={{ actorId: actor, siteId: site }} contextual selection={selection} />)
  const frame = screen.getByTitle('Robots conversation') as CanvasChatFrame
  const messageRef = { current: '' }, activeRobotInstance = { id: instance }
  const { result } = renderHook(() => {
    const { replies, add } = useCanvasReplies(actor, site, instance)
    const sender = useMessageSending({ actor, activeRobotInstance, selectedConversationId: instance,
      hostScreen, beginCanvasTurn: () => bindCanvasChat(frame, () => true, true), onCanvasReply: add,
      selectedActivity: 'ask', selectedContext, skillSelection: { skill_mode: 'auto', skill_slugs: [] },
      messageRef, onClearMessage: () => { messageRef.current = '' },
    })
    return { ...sender, replies }
  })
  const send = async (message: string) => {
    messageRef.current = message
    await act(async () => { await result.current.handleSendMessage(undefined, [], true) })
  }
  return { result, send, receiveReceipt, flushSelection, selection }
}

const followUp = 'Repeat my instruction, add captions and animations.'
test('current Ask delivers a checked save but relies on history for both answers', async () => {
  const { send, receiveReceipt, result } = conversation()
  const first = address(), second = address()
  stream(accepted(first), completed(first, { resource_private: undefined, assistant_response: 'First answer' }))
  await send('Read the composition.')
  expect(result.current.replies).toBeUndefined()
  stream(accepted(second), completed(second, { resource_private: undefined, assistant_response: 'Saved.', resource_receipt: receipt() }))
  await send(followUp)
  expect(receiveReceipt.mock.calls).toEqual([[receipt()]])
  expect(result.current.replies).toMatchObject([{ persisted: true, receipt: receipt() }])
  expect(toast).not.toHaveBeenCalled()
})

test.each(['at the top with a slide-up entrance lasting 370 ms', 'on the left with a fade lasting 510 ms'])(
  'Ask keeps the instance, not a copy of the earlier instruction: %s', async constraint => {
    const { send, selection, flushSelection, receiveReceipt, result } = conversation()
    const first = address(), second = address()
    const instruction = `For my next edit, put the explanations ${constraint}. Do not edit or transcribe yet.`
    stream(accepted(first), completed(first, {}))
    await send(instruction)
    expect(receiveReceipt).not.toHaveBeenCalled()
    expect(result.current.replies).toHaveLength(1)
    selection.hint.view.playhead_ms = 2400
    stream(accepted(second), completed(second, { assistant_response: undefined, resource_receipt: receipt() }))
    await send(followUp)

    expect(http).toHaveBeenCalledTimes(2)
    expect(flushSelection).toHaveBeenCalledTimes(2)
    const ids = http.mock.calls.map(([url, init], index) => {
      expect(url).toBe('/api/robots/instance/assistant')
      expect(init.method).toBe('POST')
      const { context, request_id, ...body } = JSON.parse(init.body)
      expect(request_id).toEqual(expect.any(String))
      expect(body).toEqual({ activity: 'ask', message: index ? followUp : instruction, site_id: site, instance_id: instance,
        system_prompt: 'answer', client_persisted: false, skill_mode: 'auto', skill_slugs: [], expected_results_amount: 1,
        resource_context: { type: 'canvas', id: canvas, version: 7, read_only: false, selection: [], metadata: { playhead_ms: index ? 2400 : 1250 } } })
      expect(JSON.parse(context)).toEqual({ host_screen: hostScreen, records: [], mediaType: 'text', output_type: 'text',
        parameters: {}, selected_context: selectedContext })
      return request_id
    })
    expect(ids[0]).not.toBe(ids[1])
    expect(receiveReceipt.mock.calls).toEqual([[receipt()]])
    const rows = withCanvasReplies(ids.map(id => ({ id: `log-request-${instance}-${id}`, content: 'Ask' })), result.current.replies, instance)
    render(<>{rows.map(row => <div key={row.id}>{row.content}{row.kind === 'answer' && row.detail}</div>)}</>)
    expect(screen.getByText('Private answer')).toBeVisible()
    expect(screen.getByRole('link', { name: 'View saved version 8' })).toHaveAttribute('href', receipt().editor_path)
    expect(from).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    expect(sessionStorage.length + localStorage.length).toBe(0)
  })

test.each([
  ['other target', { resource_receipt: receipt(8, randomUUID()) }],
  ['same revision marked changed', { resource_receipt: receipt(7) }],
  ['stale', { resource_receipt: receipt(6) }],
  ['skipped revision', { resource_receipt: receipt(9) }],
  ['failed outcome', { resource_outcome: 'failed', resource_receipt: receipt() }],
  ['unsafe path', { resource_receipt: { ...receipt(), editor_path: 'https://outside.invalid' } }],
  ['read only', { resource_receipt: receipt() }],
  ['wrong action', { user_log_id: randomUUID(), resource_receipt: receipt() }],
  ['wrong request', { request_id: randomUUID(), resource_receipt: receipt() }],
  ['replayed', { replayed: true, resource_receipt: receipt() }],
] as const)('never delivers an inconsistent private completion: %s', async (problem, data) => {
  const { send, receiveReceipt, result } = conversation(problem === 'read only' ? 7 : undefined)
  const ids = address()
  stream(accepted(ids), completed(ids, data))
  await send(followUp)
  expect(result.current.turnStatus.check?.phase).toBe('unconfirmed')
  expect(result.current.replies).toBeUndefined()
  expect(receiveReceipt).not.toHaveBeenCalled()
  expect(http).toHaveBeenCalledTimes(1)
})

test.each(['interrupted', 'unconfirmed', 'recorded', 'cancelled', 'conflicting admission'])(
  '%s: never replay a send or promote an intermediate receipt', async problem => {
    const { send, receiveReceipt, result } = conversation()
    const ids = address(), other = address()
    const effect = { ...ids, resource_private: true, resource_receipt: receipt(), assistant_response: 'Private answer' }
    if (problem === 'recorded') json(202, { ...effect, success: true, code: 'ASSISTANT_REQUEST_RECORDED', replayed: true, action_status: 'completed' })
    if (problem === 'interrupted') stream(accepted(ids), sse('progress', effect))
    if (problem === 'unconfirmed') stream(accepted(ids), sse('unconfirmed', { ...effect, success: false, execution_status: 'unconfirmed' }))
    if (problem === 'cancelled') stream(accepted(ids), sse('error', { ...effect, success: false, error: { code: 'ASSISTANT_WORKFLOW_CANCELLED' } }))
    if (problem === 'conflicting admission') stream(accepted(ids), accepted(other), completed(other, { resource_receipt: receipt() }))
    await send(followUp)
    if (problem === 'interrupted' || problem === 'unconfirmed') await send(followUp) // Even an explicit retry is fenced.
    expect(http).toHaveBeenCalledTimes(1)
    expect(result.current.turnStatus.check?.phase).not.toBe('completed')
    expect(result.current.replies).toBeUndefined()
    expect(receiveReceipt).not.toHaveBeenCalled()
    expect(JSON.stringify([toast.mock.calls, sessionStorage, localStorage])).not.toMatch(/Private answer|resource_receipt|captions/)
    expect(from).not.toHaveBeenCalled()
  })

test.each([
  ['discovery', 'forbidden', /access denied/i],
  ['read', 'not_found', /not found/i],
  ['inference', 'unavailable', /temporarily unavailable/i],
  ['audio', 'no_audio', /no usable audio/i],
  ['audio', 'transcription_disabled', /disabled/i],
  ['audio', 'insufficient_credits', /credits/i],
  ['audio', 'timing_unavailable', /timing/i],
  ['audio', 'audio_decode_failed', /decode/i],
  ['audio', 'transcription_unconfirmed', /charge is unconfirmed/i],
  ['write', 'version_conflict', /changed/i],
  ['verification', 'unknown_outcome', /unconfirmed/i],
] as const)('projects safe %s errors (%s), never provider details', async (stage, code, reason) => {
  const { send, receiveReceipt, result } = conversation()
  const ids = address(), paused = code === 'unknown_outcome' || code === 'transcription_unconfirmed'
  const error = { stage, code, message: 'Private transcript', details: 'Private source' }
  if (stage === 'discovery') json(403, { success: false, execution_started: false, error })
  else stream(accepted(ids), sse(paused ? 'paused' : 'error', { ...ids, success: false, error, resource_private: true,
    execution_status: paused ? 'paused' : 'failed', resource_outcome: paused ? 'paused' : 'failed', resource_receipt: receipt() }))
  await send(followUp)
  const notice = JSON.stringify(toast.mock.calls)
  expect(notice).not.toMatch(/Private|selection|try again/i)
  expect(notice).toContain(`Canvas ${stage} (${code})`)
  expect(notice).toMatch(reason)
  if (paused) expect(result.current.turnStatus.check?.phase).toBe('paused')
  expect(result.current.replies).toBeUndefined()
  expect(receiveReceipt).not.toHaveBeenCalled()
  expect(from).not.toHaveBeenCalled()
  expect(http).toHaveBeenCalledTimes(1)
})

test('an unknown private failure cannot supply UI text or become a successful turn', async () => {
  const { send, result } = conversation()
  const ids = address()
  stream(accepted(ids), sse('error', { ...ids, success: false, resource_private: true,
    error: { stage: 'Private stage', code: 'Private code', message: 'Private transcript' } }))
  await send(followUp)
  expect(result.current.turnStatus.check?.phase).toBe('unconfirmed')
  expect(JSON.stringify(toast.mock.calls)).not.toContain('Private')
  expect(http).toHaveBeenCalledTimes(1)
})