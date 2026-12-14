'use client'

import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/app/components/ui/button'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { ComposerSendButton } from './components/ComposerControls'
import { DraftTextAttachment } from './components/DraftTextAttachment'
import { JumpToLatest } from './components/JumpToLatest'
import { ThinkingIndicator } from './components/ThinkingIndicator'
import { bindingKey, type ScreenAssistantAdapter } from '../screen-assistant/contract'
import { usePrivateConversation } from '../screen-assistant/use-private-conversation'
import { useConversationFollow, useFollowObservers } from './use-conversation-follow'
import { RobotsConversation } from './conversation'
import { getBoundAssistantActions } from '../screen-assistant/assistant-actions'
import type { ScreenFaq } from '../screen-assistant/faq-types'

export type EmbeddedMessagesProps = {
  presentation: 'embedded'; adapter: ScreenAssistantAdapter; guide?: ScreenFaq
}

function PrivateMessages({ adapter, guide }: EmbeddedMessagesProps) {
  const chat = usePrivateConversation(adapter)
  const follow = useConversationFollow()
  useFollowObservers(follow)
  useLayoutEffect(() => { follow.scrollToBottomImmediateIfStuck() })
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const busy = chat.phase !== 'idle', unavailable = !adapter.selection && !!adapter.binding.resourceId
  const target = adapter.binding.screen === 'assets' ? 'this asset' : adapter.binding.resourceId ? 'this Canvas' : 'your canvases'
  const suggestedActions = getBoundAssistantActions(adapter.binding, adapter.selection, chat.dismissed)

  return <RobotsConversation presentation="embedded" target={target} selection={adapter.selection} suggestedActions={suggestedActions} guide={guide}
    startInstance={!adapter.binding.instanceId && !adapter.binding.nodeId ? chat.startInstance : undefined}
    listRef={follow.messagesContainerRef} onScroll={follow.recordScroll} textareaRef={textareaRef}
    turns={chat.turns.map(({ id, message, reply }) => ({ id, message,
      answer: reply ? (reply.replayed ? 'The original request completed. Its private answer was not restored.' : reply.text ?? '') : undefined,
      detail: reply?.receipt ? <a className="underline" href={reply.receipt.editor_path} target="_blank" rel="noopener noreferrer">View saved version {reply.receipt.version}</a>
        : adapter.binding.screen !== 'assets' && <p className="text-xs text-muted-foreground">No saved revision was confirmed for this turn.</p>,
    }))}
    notice={<>
      {follow.showJumpToLatest && <JumpToLatest visible onClick={follow.resumeFollowing} />}
      {chat.notice && <p role="status" className="text-sm">{chat.notice}</p>}
      {chat.phase === 'creating' && <p role="status" className="text-sm">Creating an instance…</p>}
      {chat.phase === 'unknown' && <Button size="sm" variant="outline" onClick={() => void chat.submit(true)}>Check status</Button>}
      {['preparing','running','checking'].includes(chat.phase) && <div className="flex items-center justify-between gap-2 text-sm">
        <span role="status">{chat.phase === 'preparing' ? 'Checking the selected target…' : chat.phase === 'checking' ? 'Checking status…' : <ThinkingIndicator label="Thinking…" />}</span>
        <Button size="sm" variant="outline" onClick={chat.stop}>Stop</Button>
      </div>}
    </>}
    busy={busy} unavailable={unavailable} dismissed={chat.dismissed} onDismiss={() => chat.dismiss(!chat.dismissed)}
    draft={chat.draft} onDraft={chat.setDraft} onSend={() => { follow.resumeFollowing(); void chat.submit() }}
    controls={<><DraftTextAttachment textareaRef={textareaRef} disabled={busy || unavailable} onDraft={chat.setDraft} />
      <DictationButton textareaRef={textareaRef} screenBound disabled={busy || unavailable} />
      <ComposerSendButton screenBound disabled={busy || unavailable || !chat.draft.trim()} /></>} />
}

/** Mount only after host access checks; changing binding retires the old controller. */
export function EmbeddedMessagesView(props: EmbeddedMessagesProps) {
  return <PrivateMessages key={bindingKey(props.adapter.binding)} {...props} />
}