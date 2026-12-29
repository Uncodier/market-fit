import { privateReply } from '@/lib/robots/private-reply'
import { act, render, renderHook, screen } from '@testing-library/react'
import { TextEncoder } from 'node:util'
import { canvasReply, prepareEditorHint } from '@/app/robots/canvas-chat-context'
import type { CanvasEditorHandle } from '@/app/components/canvas/CanvasEditor'
import { visibleCanvasTimeline, withCanvasReplies } from '@/app/components/simple-messages-view/canvas-reply-rows'
import { useCanvasReplies } from '@/app/components/simple-messages-view/hooks/use-canvas-replies'

let mockAllowed = true
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({ canvasFeatures: { editor: true, assistant: true },
  isReady: true, verifiedWorkspaceLists: { actorId: 'actor', siteId: 'site' }, canAccessNavKey: () => mockAllowed }) }))
const id = '40000000-0000-4000-8000-000000000004'
const receipt = { saved: true, changed: true, canvas_id: id, version: 3, editor_path: `/canvas/${id}?version=3` }
beforeAll(() => Object.assign(globalThis, { TextEncoder }))

test('current Ask renders the stored answer once and keeps the verified editor link', () => {
  const admitted = { instanceId: 'instance', userLogId: 'action' }
  const data = { instance_id: 'instance', user_log_id: 'action', resource_outcome: 'completed', assistant_response: 'Edit verified.' }
  const rows = [{ id: 'answer', content: data.assistant_response }]
  const read = canvasReply(data, 'turn', admitted)!
  expect(read.persisted).toBe(true)
  expect(withCanvasReplies(rows, [read], 'instance')).toEqual(rows)
  const saved = canvasReply({ ...data, resource_receipt: receipt }, 'turn', admitted)!
  const timeline = withCanvasReplies(rows, [saved], 'instance')
  render(<>{timeline.map(row => <div key={row.id}>{row.content}{row.kind === 'answer' && row.detail}</div>)}</>)
  expect(screen.getAllByText(data.assistant_response)).toHaveLength(1)
  expect(screen.getByRole('link')).toHaveAttribute('href', receipt.editor_path)
  expect(canvasReply({ ...data, user_log_id: 'other' }, 'turn', admitted)).toBeUndefined()
  expect(canvasReply({ ...data, resource_outcome: 'paused' }, 'turn', admitted)).toBeUndefined()
})

test('legacy private completions receive ephemeral text and checked links in the ordinary timeline', () => {
  const text = '<img src="https://private.invalid/example.jpg">'
  const admitted = { instanceId: 'instance', userLogId: 'action' }, address = { instance_id: 'instance', user_log_id: 'action' }
  expect(canvasReply({ ...address, assistant_response: text, resource_receipt: receipt }, 'turn', admitted)).toBeUndefined()
  const marked = { ...address, resource_private: true, assistant_response: text }
  expect(canvasReply({ ...marked, instance_id: 'another' }, 'turn', admitted)).toBeUndefined()
  expect(canvasReply({ ...marked, user_log_id: 'another' }, 'turn', admitted)).toBeUndefined()
  expect(canvasReply({ ...marked, resource_receipt: { ...receipt, editor_path: 'https://untrusted.invalid' } }, 'turn', admitted)).toEqual({ instanceId: 'instance', requestId: 'turn', text })
  const reply = canvasReply({ ...marked, resource_receipt: receipt }, 'turn', admitted)!
  const rows = withCanvasReplies([{ id: 'log-request-instance-turn', content: 'Ask' }, { id: 'later', content: 'Next question' }], [reply], 'instance')
  expect(rows.map(r => r.id)).toEqual(['log-request-instance-turn', 'canvas-answer-turn', 'later'])
  render(<>{rows.map(row => <div key={row.id}>{row.content}{row.kind === 'answer' && row.detail}</div>)}</>)
  expect(screen.getByText(text)).toBeVisible(); expect(screen.queryByRole('img')).toBeNull()
  expect(screen.getByRole('link', { name: 'View saved version 3' })).toHaveAttribute('href', receipt.editor_path)
})

test('delivery notes do not duplicate live replies, obscure failures or erase historical saves', () => {
  const notice = (message: string, event?: string, parent = 'action') => ({ type: 'log' as const, timestamp: '', data: {
    message, level: 'info', log_type: 'system', instance_id: 'instance', parent_log_id: parent,
    details: { event, source: 'canvas_tool', response_type: 'operational_notice', user_log_id: parent },
  } })
  const failure = notice('Canvas: Screen assistant is unavailable.')
  const earlier = notice('Saved', 'resource_receipt', 'earlier')
  const saved = notice('Saved', 'resource_receipt')
  const legacy = notice('Robots saved Canvas revision 3.')
  const rows = [failure, earlier, notice('Robots returned a private Canvas response.'), notice('Delivered', 'resource_private_reply'), saved, legacy]
  const reply = canvasReply({ instance_id: 'instance', user_log_id: 'action', resource_private: true, resource_receipt: receipt },
    'request', { instanceId: 'instance', userLogId: 'action' })!
  expect(visibleCanvasTimeline(rows, [reply])).toEqual([failure, earlier])
  expect(visibleCanvasTimeline(rows)).toEqual([failure, earlier, saved, legacy])
  expect(visibleCanvasTimeline(rows, [{ ...reply, instanceId: 'other' }])).toEqual([failure, earlier, saved, legacy])
})

test('private answers retire on scope or access changes, including late results after leaving and returning', () => {
  const hook = renderHook(({ instance }) => useCanvasReplies('actor', 'site', instance), { initialProps: { instance: 'one' } })
  const old = hook.result.current.add, reply = { instanceId: 'one', requestId: 'turn', text: 'Private content' }
  act(() => old(reply)); expect(hook.result.current.replies).toEqual([reply])
  hook.rerender({ instance: 'two' }); expect(hook.result.current.replies).toBeUndefined()
  hook.rerender({ instance: 'one' }); act(() => old(reply)); expect(hook.result.current.replies).toBeUndefined()
  const previous = hook.result.current.add
  mockAllowed = false; hook.rerender({ instance: 'one' }); mockAllowed = true; hook.rerender({ instance: 'one' })
  act(() => previous(reply)); expect(hook.result.current.replies).toBeUndefined()
  expect(sessionStorage.length + localStorage.length).toBe(0)
})

test.each([true, false])('a first reply follows only its exact admitted instance, completion before route change: %s', early => {
  type View = { instance?: string; selected: string }
  const hook = renderHook(({ instance, selected }: View) => useCanvasReplies('actor', 'site', instance, selected), { initialProps: { selected: 'new' } as View })
  const first = hook.result.current.add, reply = { requestId: 'first', instanceId: 'one', text: 'Private first answer' }
  if (early) act(() => first(reply))
  hook.rerender({ selected: 'one' }); expect(hook.result.current.replies).toBeUndefined() // Waiting for the visible RLS row.
  hook.rerender({ selected: 'one', instance: 'one' }); if (!early) act(() => first(reply))
  expect(hook.result.current.replies).toEqual([reply])
  hook.rerender({ selected: 'other' }); expect(hook.result.current.replies).toBeUndefined()
  hook.rerender({ selected: 'one', instance: 'one' }); act(() => first(reply))
  expect(hook.result.current.replies).toBeUndefined()
})

test('an unsafe HTML object ID fails closed; omitting objects sends only the saved pointer', async () => {
  const s = { hint: { schema_version: 1, screen_key: 'canvases', resource: { kind: 'canvas', id, version: 2 },
    selection: [{ kind: 'element', layer_id: 'title', id: 'https://private.invalid/image.jpg' }], view: { mode: 'design', playhead_ms: 420 } },
    label: 'Private element title', readOnly: false }
  const editor = { getSelection: () => s, flushSelection: async () => s } as unknown as CanvasEditorHandle
  await expect(prepareEditorHint(editor, id)).rejects.toThrow(/referenced safely/)
  await expect(prepareEditorHint(editor, id, undefined, true)).resolves.toEqual({ canvas_id: id, version: 2, selection: [], read_only: false, omit_selection: true })
  await expect(prepareEditorHint(editor, id, 1, true)).rejects.toThrow(/changed/)
})
test('another resource can validate its own private receipt without a document revision',()=>{
  const action={instanceId:'instance',userLogId:'action'}
  const delivery={instance_id:'instance',user_log_id:'action',resource_private:true,resource_outcome:'completed',resource_receipt:{eventId:'evt'}}
  const parse=(raw:unknown)=>raw===delivery.resource_receipt?delivery.resource_receipt:false as const
  expect(privateReply(delivery,'turn',action,parse)?.receipt).toEqual({eventId:'evt'})
  expect(privateReply({...delivery,user_log_id:'other'},'turn',action,parse)).toBeUndefined()
  expect(privateReply({...delivery,resource_receipt:{}},'turn',action,parse)).toBeUndefined()
})
