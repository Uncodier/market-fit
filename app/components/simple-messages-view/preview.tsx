'use client'

import { useRef, useState } from 'react'
import { SimpleMessagesView, type SimpleMessagesViewProps } from './conversation'
import { RobotsComposer } from './components/RobotsComposer'
import { ComposerSendButton } from './components/ComposerControls'
import { ComposerAttachment } from './components/ComposerAttachment'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { NewInstanceButton } from '../screen-assistant/NewInstanceButton'
import { ScreenSelectionAppendix } from '../screen-assistant/ScreenSelectionAppendix'
import type { ScreenSelection } from '../screen-assistant/contract'

type Shortcuts = NonNullable<SimpleMessagesViewProps['shortcuts']>

/** A non-sending source for the native view. No private adapter or instance lookup. */
export function PreviewRobotsConversation({ selection, suggestedActions, guide }: {
  selection: ScreenSelection | null; suggestedActions?: Shortcuts['actions']; guide?: Shortcuts['guide']
}) {
  const [draft, setDraft] = useState(''), [reset, setReset] = useState(0)
  const textarea = useRef<HTMLTextAreaElement>(null), composer = useRef<HTMLDivElement>(null)
  return <SimpleMessagesView presentation="preview" pane empty rows={[]} composerRef={composer} bottomPadding={0}
    shortcuts={{ actions: suggestedActions, guide, preview: true, activePrompt: draft, onPick: setDraft }}
    beforeInput={selection && <ScreenSelectionAppendix key={reset} selection={selection} />}
    input={<RobotsComposer compact ref={textarea} aria-label="Demo assistant message" placeholder="Messaging is disabled in this demo"
      value={draft} maxLength={16000} disabled actions={<>
        <ComposerAttachment disabled title="Attachments are disabled in this demo" />
        <DictationButton textareaRef={textarea} disabled /><ComposerSendButton disabled />
      </>} />}
    extra={<NewInstanceButton preview start={() => { setDraft(''); setReset(value => value + 1); return true }} />} />
}