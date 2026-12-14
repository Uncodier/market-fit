'use client'

import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref, type RefObject } from 'react'
import type { ScreenSelection } from '../screen-assistant/contract'
import type { AssistantAction } from '../screen-assistant/assistant-actions'
import { AssistantShortcuts } from '../screen-assistant/AssistantShortcuts'
import type { ScreenFaq } from '../screen-assistant/faq-types'
import { NewInstanceButton, type StartInstance } from '../screen-assistant/NewInstanceButton'
import { ConversationAnswer, ConversationUserMessage } from './components/ConversationMessages'
import { ConversationSurface } from './components/ConversationSurface'
import { RobotsComposer } from './components/RobotsComposer'
import { FloatingComposer } from './components/FloatingComposer'
import { ComposerAttachment } from './components/ComposerAttachment'
import { ComposerSendButton } from './components/ComposerControls'
import { ComposerAppendix } from './components/ComposerAppendix'
import { Button } from '@/app/components/ui/button'
import { ChevronDown, ChevronUp, Target } from '@/app/components/ui/icons'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { useComposerClearance } from './use-composer-clearance'
import { resizeComposerTextarea } from '@/app/hooks/optimized-message-state-utils'

type DisplayTurn = { id: string; message?: string; answer?: string; detail?: ReactNode }
type ScopedProps = {
  presentation: 'embedded'; target: string; selection: ScreenSelection | null; turns: DisplayTurn[]
  notice: ReactNode; dismissed: boolean; onDismiss: () => void; busy: boolean; unavailable: boolean
  draft: string; onDraft: (text: string) => void; onSend: () => void; controls: ReactNode
  textareaRef: RefObject<HTMLTextAreaElement | null>; listRef: Ref<HTMLDivElement>; onScroll: () => void
  startInstance?: StartInstance
}
type WorkspaceProps = Omit<ComponentProps<typeof ConversationSurface>, 'presentation'> & { presentation: 'workspace' }
type PaneProps = (ScopedProps | { presentation: 'preview'; selection: ScreenSelection | null }) & {
  suggestedActions?: readonly AssistantAction[]; guide?: ScreenFaq
}

function selectionName(s: ScreenSelection) {
  const time = s.hint.view.playhead_ms
  const label = s.label ?? (s.hint.selection.length ? `${s.hint.selection.length} selected` : s.hint.resource.kind === 'canvas' ? 'Whole Canvas' : 'Asset')
  return time === undefined ? label : `${label} · ${String(Math.floor(time / 60000)).padStart(2, '0')}:${((time % 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

/** Hosts extend the same conversation without importing each other's data controllers. */
export function RobotsConversation(props: WorkspaceProps | PaneProps) {
  if (props.presentation === 'workspace') return <ConversationSurface {...props} />
  return <PaneConversation {...props} />
}

function PaneConversation(props: PaneProps) {
  const live = props.presentation === 'embedded' ? props : null
  const { selection } = props
  const previewRef = useRef<HTMLTextAreaElement>(null), textareaRef = live?.textareaRef ?? previewRef
  const contentRef = useRef<HTMLDivElement>(null)
  const [clearance, setClearance] = useState(150)
  const [selectionExpanded, setSelectionExpanded] = useState(false)
  const [previewDraft, setPreviewDraft] = useState('')
  const detailsId = useId()
  const showDetails = Boolean(selection && !live?.unavailable && !live?.dismissed && selectionExpanded)
  const draft = live?.draft ?? previewDraft, previousLength = useRef(0)
  useLayoutEffect(() => {
    if (textareaRef.current) resizeComposerTextarea(textareaRef.current, { previousLength: previousLength.current, maxHeight: 220 })
    previousLength.current = draft.length
  }, [textareaRef, draft])
  useComposerClearance(contentRef, clearance, setClearance)
  const footer = <FloatingComposer pane contentRef={contentRef} expanded={showDetails}
    hasShortcuts={!live?.turns.length && !!(props.suggestedActions?.length || props.guide?.entries.length)}>
    {live?.notice}
    <AssistantShortcuts actions={props.suggestedActions} guide={props.guide} preview={!live} activePrompt={draft}
      compact={!!live?.turns.length} disabled={live?.busy || live?.unavailable} onPick={prompt => {
        if (!live) { setPreviewDraft(prompt); return }
        if (live.busy || live.unavailable) return
        if (!live.draft) live.onDraft(prompt)
        textareaRef.current?.focus()
      }} />
    {live?.unavailable ? <p role="status" className="text-sm">Target unavailable. Select it again before sending.</p> : selection &&
      <ComposerAppendix>
        <div className="flex min-w-0 items-center gap-2">
          {!live?.dismissed ? <button type="button" aria-expanded={showDetails} aria-controls={detailsId}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => setSelectionExpanded(open => !open)}>
            <Target aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">Using selection: {selectionName(selection)}</span>
            <span className="grid size-6 shrink-0 place-items-center">
              {showDetails ? <ChevronUp aria-hidden className="size-3" /> : <ChevronDown aria-hidden className="size-3" />}
            </span>
          </button> : <span className="min-w-0 flex-1 text-sm text-muted-foreground">No selection or playhead for this message</span>}
          {live && <Button type="button" variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs" disabled={live.busy}
            onClick={() => { setSelectionExpanded(false); live.onDismiss() }}>{live.dismissed ? 'Include' : 'Dismiss'}</Button>}
        </div>
        {!live?.dismissed && <div id={detailsId} hidden={!showDetails} className="mt-2 max-h-48 overflow-y-auto break-all text-xs text-muted-foreground">
          <p>{selection.hint.resource.kind} {selection.hint.resource.id}
            {selection.hint.resource.kind === 'canvas' && ` · v${selection.hint.resource.version}`}</p>
          {selection.hint.selection.map((ref, i) => <p key={i}>{ref.kind}: {'id' in ref ? ref.id : `${ref.layer_id} (${ref.source_range.start}–${ref.source_range.end})`}</p>)}
        </div>}
      </ComposerAppendix>}
    <RobotsComposer compact ref={textareaRef} aria-label={live ? 'Message to Robots' : 'Demo assistant message'}
      placeholder={live ? 'Ask Robots…' : 'Messaging is disabled in this demo'} value={draft}
      maxLength={16000} disabled={!live || live.busy} actions={live ? live.controls : <>
        <ComposerAttachment disabled title="Attachments are disabled in this demo" />
        <DictationButton textareaRef={previewRef} disabled />
        <ComposerSendButton disabled />
      </>}
      onChange={live ? e => live.onDraft(e.target.value) : undefined}
      onSend={live ? () => { if (!live.busy && !live.unavailable && live.draft.trim()) live.onSend() } : undefined} />
  </FloatingComposer>

  return <>
  {!live ? <NewInstanceButton preview start={() => { setPreviewDraft(''); setSelectionExpanded(false); return true }} /> :
    live.startInstance && <NewInstanceButton start={live.startInstance} disabled={live.busy || live.unavailable} hasDraft={() => !!live.draft.trim()} />}
  <ConversationSurface presentation={props.presentation} listRef={live?.listRef} onScroll={live?.onScroll} footer={footer}>
    <div className="space-y-4 [&>:first-child]:px-8" style={{ paddingBottom: clearance }}>
      {!live?.turns.length && live && <p className="text-xs text-muted-foreground">Private conversation about {live.target}.</p>}
      {live?.turns.map(turn => <div key={turn.id} className="space-y-3">
        {turn.message && <ConversationUserMessage compact name="You"><p className="whitespace-pre-wrap">{turn.message}</p></ConversationUserMessage>}
        {turn.answer !== undefined && <ConversationAnswer compact header={<span className="text-sm font-medium text-primary">Robots</span>}>
          <p className="whitespace-pre-wrap">{turn.answer}</p>{turn.detail}
        </ConversationAnswer>}
      </div>)}
    </div>
  </ConversationSurface></>
}