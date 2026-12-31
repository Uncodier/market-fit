import React, { useEffect, useRef, useState } from 'react'
import { Key } from "@/app/components/ui/icons"
import { ComposerAttachment } from './ComposerAttachment'
import { ComposerOptions, EffortSelector, useComposerLabels } from './ComposerOptions'
import type { AskEffort } from '../hooks/use-ask-effort'
import { ContextSelectorModal } from "@/app/components/ui/context-selector-modal"
import { Button } from "@/app/components/ui/button"
import { ComposerSendButton } from './ComposerControls'
import { RobotsComposer } from './RobotsComposer'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { cn } from "@/lib/utils"
import { type SelectedContextIds } from '@/app/services/context-service'
import { MediaParametersToolbar } from './MediaParametersToolbar'
import { InstanceContextUsage } from './InstanceContextUsage'
import { ActivitySelector } from './ActivitySelector'
import { ImageParameters, VideoParameters, AudioParameters } from '../types'
import { useRequirementStatus } from '../hooks/useRequirementStatus'
import { useSite } from '@/app/context/SiteContext'
import { useLocalization } from '@/app/context/LocalizationContext'
import { areMentionsEqual, getMentionQuery } from '@/app/components/context/mention-query'
import { ContextMentionPicker } from '@/app/components/context/context-mention-picker'
import { useTypewriterPlaceholder } from '../hooks/useTypewriterPlaceholder'
import { SkillSelector, type SkillSelection } from './SkillSelector'
import { ConnectorSelector } from './ConnectorSelector'
import { MemberMentionOptions } from './MemberMentionOptions'
import { updateMentionSpans, type MentionSpan, type MentionRecipient } from './member-mention-draft'
import type { InstanceMember } from '@/lib/robots/instance-members'

import { AddSecretDialog } from '@/app/components/ui/add-secret-dialog'
import styles from './composer-toolbar.module.css'

const COMPOSER_TEXTAREA_STYLE: React.CSSProperties = {
  lineHeight: '1.5',
  overflowY: 'hidden',
  wordWrap: 'break-word',
  paddingBottom: '60px',
  height: '135px',
  width: '100%',
}

interface MessageInputProps {
  effort?: AskEffort
  assistantPane?: boolean
  message: string
  selectedActivity: string
  selectedContext: SelectedContextIds
  onMessageChange: (message: string) => void
  handleMessageChange?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  onActivityChange: (activity: string) => void
  onContextChange: (context: SelectedContextIds) => void
  onSubmit: (onAccepted?: () => void, recipients?: MentionRecipient[]) => void | Promise<void>
  onAttachFiles?: (files: File[]) => void
  isUploading?: boolean
  viewerId?: string
  disabled: boolean
  placeholder: string
  textareaRef: React.RefObject<HTMLTextAreaElement> | React.MutableRefObject<HTMLTextAreaElement | null>
  // Media parameters
  imageParameters: ImageParameters
  videoParameters: VideoParameters
  audioParameters: AudioParameters
  onImageParameterChange: (key: keyof ImageParameters, value: any) => void
  onVideoParameterChange: (key: keyof VideoParameters, value: any) => void
  onAudioParameterChange: (key: keyof AudioParameters, value: any) => void
  // Instance prop
  activeRobotInstance?: any
  isBrowserVisible?: boolean
  placeholderSuggestions?: readonly string[]
  isEmptyState?: boolean
  skillSelection: SkillSelection
  onSkillSelectionChange: (selection: SkillSelection) => void
  connectorSelector?: Omit<React.ComponentProps<typeof ConnectorSelector>, 'siteId' | 'disabled'> & { scope: string }
}

const MessageInputComponent: React.FC<MessageInputProps> = ({
  effort,
  assistantPane = false,
  message,
  selectedActivity,
  selectedContext,
  onMessageChange,
  handleMessageChange,
  onActivityChange,
  onContextChange,
  onSubmit,
  onAttachFiles,
  isUploading,
  disabled: isDisabled,
  placeholder,
  textareaRef,
  imageParameters,
  videoParameters,
  audioParameters,
  onImageParameterChange,
  onVideoParameterChange,
  onAudioParameterChange,
  activeRobotInstance,
  viewerId,
  isBrowserVisible = false,
  placeholderSuggestions,
  isEmptyState = false,
  skillSelection,
  onSkillSelectionChange,
  connectorSelector,
}) => {
  const [mentionState, setMentionState] = useState<{ query: string, start: number, end: number } | null>(null)
  const [hasInput, setHasInput] = useState(() => message.trim().length > 0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submissionRef = useRef<symbol | null>(null)
  const draftMentions = useRef<{ text: string; spans: MentionSpan[] }>({ text: message, spans: [] })
  const shouldRefocusRef = useRef(false)
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const text = useComposerLabels()
  const disabled = isDisabled || isSubmitting
  const savingEffort = !assistantPane && selectedActivity === 'ask' && !!effort?.saving

  // Fetch requirement status for this instance
  const { requirementStatuses } = useRequirementStatus(activeRobotInstance)
  const latestRequirementStatus = requirementStatuses.length > 0 ? requirementStatuses[requirementStatuses.length - 1] : null
  const rawRequirements = latestRequirementStatus?.requirements
  const requirementName = Array.isArray(rawRequirements) ? rawRequirements[0]?.title : rawRequirements?.title

  useEffect(() => {
    setHasInput(message.trim().length > 0)
    if (draftMentions.current.text !== message) draftMentions.current = { text: message, spans: [] }
  }, [message])

  useEffect(() => {
    setIsSubmitting(false)
    setMentionState(null)
    draftMentions.current.spans = []
    shouldRefocusRef.current = false
    return () => { submissionRef.current = null }
  }, [currentSite?.id, activeRobotInstance?.id, viewerId])

  useEffect(() => {
    if (!disabled && shouldRefocusRef.current) {
      shouldRefocusRef.current = false
      textareaRef.current?.focus()
    }
  }, [disabled, textareaRef])

  const handleSubmit = async () => {
    if (disabled || savingEffort || mentionState || submissionRef.current) return

    const submission = Symbol('message-submission')
    submissionRef.current = submission
    setIsSubmitting(true)

    const releaseInput = () => {
      // A completed stream must not unlock a newer pending submission.
      if (submissionRef.current !== submission) return
      submissionRef.current = null
      if (!textareaRef.current?.value) draftMentions.current = { text: '', spans: [] }
      shouldRefocusRef.current = true
      setIsSubmitting(false)
    }

    try {
      // Acceptance releases the composer before the assistant finishes working.
      const draft = draftMentions.current
      const recipients = draft.text === textareaRef.current?.value ? [...new Map(draft.spans.map(span =>
        [span.userId, { userId: span.userId, name: span.name, extendAccess: span.extendAccess }])).values()] : []
      if (recipients.length) await onSubmit(releaseInput, recipients)
      else await onSubmit(releaseInput)
    } finally {
      releaseInput()
    }
  }

  // Calculate dynamic placeholder based on context and requirements
  const contextCount = Object.values(selectedContext).reduce((acc: number, curr: any) => acc + (curr?.length || 0), 0) as number
  const skillCount = selectedActivity !== 'robot' ? skillSelection.skill_slugs.length : 0
  const summary = [skillCount && `${text('skills')}: ${skillCount}`, contextCount && `${text('context')}: ${contextCount}`,
    connectorSelector?.selectedId && (connectorSelector.selectedName || text('connectors'))].filter(Boolean).join(', ')
  const scope = `${currentSite?.id}:${activeRobotInstance?.id}:${viewerId}:${selectedActivity}`
  const hasInstance = !!currentSite?.id && !!activeRobotInstance?.id &&
    (!activeRobotInstance.site_id || activeRobotInstance.site_id === currentSite.id)
  const attachmentDisabled = disabled || isUploading || !hasInstance
  const acceptTransfer = (event: React.SyntheticEvent, files: FileList) => {
    if (assistantPane || event.defaultPrevented || !files?.length) return
    event.preventDefault()
    if (!attachmentDisabled && !currentSite?.id?.startsWith('demo-')) onAttachFiles?.(Array.from(files))
  }
  const shouldAnimatePlaceholder = Boolean(placeholderSuggestions?.length) &&
    !hasInput &&
    !disabled &&
    !requirementName &&
    contextCount === 0
  const typewriterPlaceholder = useTypewriterPlaceholder({
    phrases: placeholderSuggestions ?? [],
    enabled: shouldAnimatePlaceholder,
  })
  
  let dynamicPlaceholder = shouldAnimatePlaceholder ? typewriterPlaceholder : placeholder
  if (placeholder === 'Ask anything...' || placeholder === 'Ask anything' || placeholder === 'Pregunta cualquier cosa...' || placeholder === 'Pregunta cualquier cosa' || placeholder === '¿Cómo te puedo ayudar hoy?') {
    const askAnythingStr = t('chat.askAnything') !== 'chat.askAnything' ? t('chat.askAnything') : '¿Cómo te puedo ayudar hoy?'
    const aboutStr = t('chat.about') !== 'chat.about' ? t('chat.about') : 'sobre'
    const andStr = t('chat.and') !== 'chat.and' ? t('chat.and') : 'y'
    const itemStr = t('chat.item') !== 'chat.item' ? t('chat.item') : 'elemento de contexto'
    const itemsStr = t('chat.items') !== 'chat.items' ? t('chat.items') : 'elementos de contexto'
    const currentItemsStr = contextCount === 1 ? itemStr : itemsStr
    
    if (requirementName && contextCount > 0) {
      dynamicPlaceholder = `${askAnythingStr} ${aboutStr} ${requirementName} ${andStr} ${contextCount} ${currentItemsStr}...`
    } else if (requirementName) {
      dynamicPlaceholder = `${askAnythingStr} ${aboutStr} ${requirementName}...`
    } else if (contextCount > 0) {
      dynamicPlaceholder = `${askAnythingStr} ${aboutStr} ${contextCount} ${currentItemsStr}...`
    } else {
      dynamicPlaceholder = `${askAnythingStr}...`
    }
  }

  const applyComposerValue = (value: string, event?: React.ChangeEvent<HTMLTextAreaElement>) => {
    const draft = draftMentions.current
    draftMentions.current = { text: value, spans: updateMentionSpans(draft.text, value, draft.spans) }
    const nextHasInput = value.trim().length > 0
    setHasInput((prev) => (prev === nextHasInput ? prev : nextHasInput))

    const cursorPosition = event?.target.selectionStart ?? value.length
    const mention = assistantPane ? null : getMentionQuery(value, cursorPosition)
    setMentionState((prev) => (areMentionsEqual(prev, mention) ? prev : mention))

    if (handleMessageChange && event) {
      handleMessageChange(event)
    } else if (handleMessageChange) {
      handleMessageChange({ target: { value } } as React.ChangeEvent<HTMLTextAreaElement>)
    } else {
      onMessageChange(value)
    }
  }

  const selectMember = (member: InstanceMember) => {
    const input = textareaRef.current
    if (!mentionState || !input || disabled) return
    const { start, end } = mentionState
    const token = `@${member.name} `
    input.setRangeText(token, start, end, 'end')
    applyComposerValue(input.value, { target: input } as React.ChangeEvent<HTMLTextAreaElement>)
    draftMentions.current.spans.push({ userId: member.userId, name: member.name, start, extendAccess: !member.hasAccess })
    setMentionState(null)
    input.focus()
  }

  const handleMentionSelect = (type: keyof SelectedContextIds, id: string, name: string) => {
    // Add to context
    const newContext = { ...selectedContext }
    newContext[type] = [...(newContext[type] || []), id]
    onContextChange(newContext)

    // Remove @query from text
    if (mentionState && textareaRef && "current" in textareaRef && textareaRef.current) {
      const currentText = textareaRef.current.value
      const before = currentText.slice(0, mentionState.start)
      const after = currentText.slice(mentionState.end)
      const newText = before + after
      
      textareaRef.current.value = newText
      applyComposerValue(newText, { target: textareaRef.current } as React.ChangeEvent<HTMLTextAreaElement>)
      
      // Reset cursor
      const newCursorPos = mentionState.start
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
          textareaRef.current.focus()
        }
      }, 0)
    }
    
    setMentionState(null)
  }

  return (
    <div className="flex-none w-full" style={{ width: '100%' }}>
      <div className={cn("mx-auto w-full max-w-[800px]", styles.composer)}>
        <RobotsComposer formId="message-form" formName="messageForm" empty={isEmptyState} compact={assistantPane} onSend={() => void handleSubmit()}
          beforeInput={!assistantPane && mentionState && (
            <ContextMentionPicker
              query={mentionState.query}
              onSelect={handleMentionSelect}
              onClose={() => { setMentionState(null); textareaRef.current?.focus() }}
            >
              {activeRobotInstance?.id && <MemberMentionOptions key={`${currentSite?.id}:${activeRobotInstance.id}:${viewerId}`}
                instanceId={activeRobotInstance.id} viewerId={viewerId} query={mentionState.query} onSelect={selectMember} />}
            </ContextMentionPicker>
          )}
          topRight={!assistantPane && activeRobotInstance?.id && currentSite?.id && (
            <InstanceContextUsage label={text('usage')} instanceId={activeRobotInstance.id} siteId={currentSite.id} />
          )}
          actions={<>
            <DictationButton key={scope} textareaRef={textareaRef} disabled={disabled} dictateLabel={text('dictate')} stopLabel={text('stop')} />
            <ComposerSendButton disabled={disabled || savingEffort || !hasInput} />
          </>}
          id="message-input"
          name="message"
          ref={textareaRef}
          defaultValue={message}
          onPaste={event => acceptTransfer(event, event.clipboardData.files)}
          onDragOver={event => {
            if (!assistantPane && event.dataTransfer.types.includes('Files')) event.preventDefault()
          }}
          onDrop={event => acceptTransfer(event, event.dataTransfer.files)}
          onChange={(e) => applyComposerValue(e.target.value, e)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (mentionState) {
              if (e.key === 'ArrowDown') {
                const option = e.currentTarget.form?.querySelector<HTMLButtonElement>('[data-context-mention-options] button:not(:disabled)')
                if (option) { e.preventDefault(); option.focus() }
                return
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                return
              }
            }
          }}
          placeholder={dynamicPlaceholder}
          disabled={disabled}
          style={{
            ...COMPOSER_TEXTAREA_STYLE,
            height: isEmptyState ? '148px' : COMPOSER_TEXTAREA_STYLE.height,
            paddingBottom: isEmptyState ? '64px' : COMPOSER_TEXTAREA_STYLE.paddingBottom,
          }}
        >
          <div className={cn('flex items-center gap-2', !assistantPane && 'mr-auto', styles.tools)}>
            {!assistantPane && <>
              <ActivitySelector
                selectedActivity={selectedActivity}
                onActivityChange={onActivityChange}
              />
              {selectedActivity === 'ask' && effort && <EffortSelector key={`effort:${scope}`} effort={effort} disabled={disabled} />}
            </>}
            <ComposerOptions key={scope} summary={summary} compact={assistantPane} disabled={disabled}
              count={contextCount + skillCount + Number(!!connectorSelector?.selectedId)}>
              {selectedActivity !== 'robot' && <SkillSelector menuLabel={text('skills')} siteId={currentSite?.id}
                value={skillSelection} onChange={onSkillSelectionChange} disabled={disabled} />}
              {/* A new embedded conversation needs its host-bound first Ask, not a connector turn. */}
              {connectorSelector && (!assistantPane || hasInstance) && <ConnectorSelector key={connectorSelector.scope} {...connectorSelector}
                menuLabel={text('connectors')} siteId={currentSite?.id} disabled={disabled} />}
              <ComposerAttachment multiple onFiles={onAttachFiles} menuLabel={text('files')} disabled={attachmentDisabled}
                title={hasInstance ? text('files') : text('start')} />
              <ContextSelectorModal selectedContext={selectedContext} onContextChange={onContextChange}
                menuLabel={text('context')} isBrowserVisible={isBrowserVisible} hideChips />
              {hasInstance && <AddSecretDialog instanceId={activeRobotInstance.id} onSecretCreated={() => {}}
                trigger={<Button type="button" size="sm" variant="ghost" data-composer-tool>
                  <Key aria-hidden />{text('secret')}
                </Button>} />}
              <MediaParametersToolbar selectedActivity={selectedActivity} imageParameters={imageParameters}
                videoParameters={videoParameters} audioParameters={audioParameters} isBrowserVisible={isBrowserVisible}
                onImageParameterChange={onImageParameterChange} onVideoParameterChange={onVideoParameterChange}
                onAudioParameterChange={onAudioParameterChange} />
            </ComposerOptions>
          </div>
        </RobotsComposer>
        {!assistantPane && effort?.failed && <p role="alert" className="px-3 text-xs text-destructive">{text('failed')}</p>}
      </div>
    </div>
  )
}

export const MessageInput = React.memo(MessageInputComponent)
