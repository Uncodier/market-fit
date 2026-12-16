import { useRef, useState } from 'react'
import { sendAssistantMessage } from '@/app/components/simple-messages-view/hooks/message-send-handlers'
import { SimpleMessagesView } from '@/app/components/simple-messages-view/conversation'
import { withCanvasReplies } from '@/app/components/simple-messages-view/canvas-reply-rows'
import { NewInstanceButton } from '@/app/components/screen-assistant/NewInstanceButton'
import { canvasControlTheme } from '@/app/components/screen-assistant/pane-control-styles'
import { bindCanvasChat } from '@/app/robots/canvas-chat-context'
import { helpFrameSession } from '@/app/robots/help-instance-binding'
import ids from './identity.json'

// Render/send integration probe, not a replacement for instance admission or DB history.
// Use the normal sender, SSE reader, private-answer renderer and real parent editor.
export function RobotsTurn() {
  const instance = '40000000-0000-4000-8000-000000000004'
  const composer = useRef(null), [draft, setDraft] = useState(''), [rows, setRows] = useState([]), [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function submit(event) {
    event.preventDefault()
    if (!draft.trim() || busy) return
    setBusy(true)
    const session = () => helpFrameSession(ids.actor, ids.site, 'canvasEditor', null)
    const binding = session(), requestId = crypto.randomUUID()
    await sendAssistantMessage({ actor: ids.actor, siteId: ids.site, messageToSend: draft, requestId,
      selectedActivity: 'ask', selectedContext: {}, skillSelection: { skill_mode: 'auto', skill_slugs: [] },
      activeRobotInstance: { id: instance }, hostScreen: { key: 'canvasEditor', title: 'Canvas editor' },
      beginCanvasTurn: () => bindCanvasChat(window.frameElement, () => !!binding && session() === binding, true),
      canSend: actor => actor === ids.actor, toast: n => setNotice(n.description),
      onAccepted: () => { setRows(old => [...old, { kind: 'user', content: draft, id: `log-request-${instance}-${requestId}` }]); setDraft('') },
      onCanvasReply: reply => setRows(old => withCanvasReplies(old, [reply], instance)),
    })
    setBusy(false)
  }
  return <div className={`relative h-dvh ${canvasControlTheme}`}><SimpleMessagesView pane rows={rows} empty={!rows.length} bottomPadding={100}
    composerRef={composer} thinkingLabel={busy ? 'Thinking' : undefined} afterRows={notice}
    input={<form onSubmit={submit}><input aria-label="Ordinary draft" value={draft} onChange={e => setDraft(e.target.value)} />
      <button disabled={busy || !draft.trim()}>Send</button></form>} extra={<NewInstanceButton start={() => false} />} /></div>
}