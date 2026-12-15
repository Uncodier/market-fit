'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { resizeComposerTextarea } from '@/app/hooks/optimized-message-state-utils'
import { getBoundAssistantActions } from '../screen-assistant/assistant-actions'
import { bindingKey, type ScreenAssistantAdapter } from '../screen-assistant/contract'
import type { ScreenFaq } from '../screen-assistant/faq-types'
import { NewInstanceButton } from '../screen-assistant/NewInstanceButton'
import { ScreenSelectionAppendix } from '../screen-assistant/ScreenSelectionAppendix'
import { usePrivateConversation } from '../screen-assistant/use-private-conversation'
import { ComposerSendButton } from './components/ComposerControls'
import { DraftTextAttachment } from './components/DraftTextAttachment'
import { RobotsComposer } from './components/RobotsComposer'
import { SimpleMessagesView, type ConversationRow } from './conversation'
import { useComposerClearance } from './use-composer-clearance'
import { useConversationFollow, useFollowObservers } from './use-conversation-follow'

type Props = { adapter: ScreenAssistantAdapter; guide?: ScreenFaq; className?: string }

/** Project private results into native timeline rows. These aren't instance logs:
 * no shared persistence, model-generated links, or workspace response actions. */
function privateRows(turns: ReturnType<typeof usePrivateConversation>['turns'], showSaveStatus: boolean) {
  const rows: ConversationRow[] = []
  for (const { id, message, reply } of turns) {
    if (message) rows.push({ id: `user-${id}`, kind: 'user', compact: true, name: 'You', content: <p className="whitespace-pre-wrap">{message}</p> })
    if (!reply) continue
    const text = reply.replayed ? 'The original request completed. Its private answer was not restored.' : reply.text
    rows.push({ id: `answer-${id}`, kind: 'answer', compact: true, content: <p className="whitespace-pre-wrap">{text}</p>,
      detail: reply.receipt ? <a className="underline" href={reply.receipt.editor_path} target="_blank" rel="noopener noreferrer">View saved version {reply.receipt.version}</a>
        : showSaveStatus && <p className="text-xs text-muted-foreground">No saved revision was confirmed for this turn.</p> })
  }
  return rows
}

function BoundSource({ adapter, guide, className }: Props) {
  const chat = usePrivateConversation(adapter)
  const follow = useConversationFollow()
  const textarea = useRef<HTMLTextAreaElement>(null), composer = useRef<HTMLDivElement>(null), previousLength = useRef(0)
  const [clearance, setClearance] = useState(150)
  useLayoutEffect(() => {
    if (textarea.current) resizeComposerTextarea(textarea.current, { previousLength: previousLength.current, maxHeight: 220 })
    previousLength.current = chat.draft.length
  }, [chat.draft])
  useComposerClearance(composer, clearance, setClearance)
  useFollowObservers(follow)
  useLayoutEffect(() => { follow.scrollToBottomImmediateIfStuck() })

  const { binding, selection } = adapter
  const busy = chat.phase !== 'idle', unavailable = !selection && !!binding.resourceId
  const disabled = busy || unavailable, target = binding.screen === 'assets' ? 'this asset' : binding.resourceId ? 'this Canvas' : 'your canvases'
  const rows = useMemo(() => privateRows(chat.turns, binding.screen !== 'assets'), [chat.turns, binding.screen])
  const pending = ['preparing', 'running', 'checking'].includes(chat.phase)
  return <SimpleMessagesView presentation="embedded" pane className={className} empty={!rows.length} rows={rows} composerRef={composer}
    listRef={follow.messagesContainerRef} onScroll={follow.recordScroll} bottomPadding={clearance}
    latest={{ visible: follow.showJumpToLatest, onClick: follow.resumeFollowing }}
    beforeRows={!rows.length && <p className="text-xs text-muted-foreground">Private conversation about {target}.</p>}
    thinkingLabel={chat.phase === 'running' ? 'Thinking…' : undefined}
    afterRows={<>
      {chat.notice && <p role="status" className="text-sm">{chat.notice}</p>}
      {chat.phase === 'creating' && <p role="status">Creating an instance…</p>}
      {chat.phase === 'preparing' && <p role="status">Checking the selected target…</p>}
      {chat.phase === 'checking' && <p role="status">Checking status…</p>}
    </>}
    shortcuts={{ actions: getBoundAssistantActions(binding, selection, chat.dismissed), guide, disabled, onPick: prompt => {
      if (!disabled && !chat.draft) chat.setDraft(prompt)
      textarea.current?.focus({ preventScroll: true })
    } }}
    beforeInput={<>
      {chat.phase === 'unknown' && <Button size="sm" variant="outline" onClick={() => void chat.submit(true)}>Check status</Button>}
      {pending && <Button size="sm" variant="outline" onClick={chat.stop}>Stop</Button>}
      {unavailable ? <p role="status">Target unavailable. Select it again before sending.</p> : selection &&
        <ScreenSelectionAppendix selection={selection} dismissed={chat.dismissed} busy={busy} onDismiss={() => chat.dismiss(!chat.dismissed)} />}
    </>}
    input={<RobotsComposer compact ref={textarea} aria-label="Message to Robots" placeholder="Ask Robots…" maxLength={16000}
      value={chat.draft} onChange={e => chat.setDraft(e.target.value)} disabled={disabled}
      onSend={() => { if (!disabled && chat.draft.trim()) { follow.resumeFollowing(); void chat.submit() } }}
      actions={<><DraftTextAttachment textareaRef={textarea} disabled={disabled} onDraft={chat.setDraft} />
        <DictationButton textareaRef={textarea} screenBound disabled={disabled} />
        <ComposerSendButton screenBound disabled={disabled || !chat.draft.trim()} /></>} />}
    extra={!binding.instanceId && !binding.nodeId && <NewInstanceButton start={chat.startInstance} disabled={disabled} hasDraft={() => !!chat.draft.trim()} />} />
}

export function BoundRobotsConversation(props: Props) {
  return <BoundSource key={bindingKey(props.adapter.binding)} {...props} />
}