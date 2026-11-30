import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Key, Plus } from "@/app/components/ui/icons"
import { ContextSelectorModal } from "@/app/components/ui/context-selector-modal"
import { Button } from "@/app/components/ui/button"
import { OptimizedTextarea } from "@/app/components/ui/optimized-textarea"
import { cn } from "@/lib/utils"
import { type SelectedContextIds } from '@/app/services/context-service'
import { MediaParametersToolbar } from './MediaParametersToolbar'
import { InstanceContextUsage } from './InstanceContextUsage'
import { ActivitySelector } from './ActivitySelector'
import { ImageParameters, VideoParameters, AudioParameters } from '../types'
import { useAttachmentUpload } from '../hooks/useAttachmentUpload'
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
  message: string
  selectedActivity: string
  selectedContext: SelectedContextIds
  onMessageChange: (message: string) => void
  handleMessageChange?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void
  onActivityChange: (activity: string) => void
  onContextChange: (context: SelectedContextIds) => void
  onSubmit: (onAccepted?: () => void, recipients?: MentionRecipient[]) => void | Promise<void>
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
  message,
  selectedActivity,
  selectedContext,
  onMessageChange,
  handleMessageChange,
  onActivityChange,
  onContextChange,
  onSubmit,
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
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const disabled = isDisabled || isSubmitting
  const { uploadFile, isUploading } = useAttachmentUpload({ 
    siteId: currentSite?.id || '',
    instanceId: activeRobotInstance?.id
  })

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
    if (disabled || mentionState || submissionRef.current) return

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
    const mention = getMentionQuery(value, cursorPosition)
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

  // Handle file selection
  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (!files || files.length === 0) return

    for (const file of Array.from(files)) {
      await uploadFile(file)
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  return (
    <div className="flex-none w-full" style={{ width: '100%' }}>
      <div className={cn("mx-auto w-full max-w-[800px]", styles.composer)}>
        <form id="message-form" name="messageForm" className="relative w-full" onSubmit={(e) => {
          if (e.target !== e.currentTarget) return
          e.preventDefault()
          void handleSubmit()
        }}>
          <div className="relative w-full">
            {mentionState && (
              <ContextMentionPicker 
                query={mentionState.query} 
                onSelect={handleMentionSelect}
                onClose={() => { setMentionState(null); textareaRef.current?.focus() }}
              >
                {activeRobotInstance?.id && <MemberMentionOptions key={`${currentSite?.id}:${activeRobotInstance.id}:${viewerId}`}
                  instanceId={activeRobotInstance.id} viewerId={viewerId} query={mentionState.query} onSelect={selectMember} />}
              </ContextMentionPicker>
            )}
            
            <OptimizedTextarea
              id="message-input"
              name="message"
              data-1p-ignore="true"
              data-gramm="false"
              data-gramm_editor="false"
              data-enable-grammarly="false"
              ref={textareaRef}
              defaultValue={message}
              onChange={(e) => applyComposerValue(e.target.value, e)}
              onKeyDown={(e) => {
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
                
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleSubmit()
                }
              }}
              placeholder={dynamicPlaceholder}
              className={cn(
                "peer w-full resize-none box-border border focus-visible:outline-none",
                isEmptyState
                  ? "min-h-[148px] rounded-[24px] border-border/70 bg-card/90 px-6 py-5 text-[17px] shadow-lg shadow-black/[0.04] transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-muted-foreground/70 focus-visible:border-primary/30 focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-primary/[0.06] dark:border-white/10 dark:bg-card/75 dark:shadow-black/25"
                  : "min-h-[135px] rounded-2xl border-input bg-background py-4 pl-[27px] pr-[27px] text-base"
              )}
              disabled={disabled}
              style={{
                ...COMPOSER_TEXTAREA_STYLE,
                height: isEmptyState ? '148px' : COMPOSER_TEXTAREA_STYLE.height,
                paddingBottom: isEmptyState ? '64px' : COMPOSER_TEXTAREA_STYLE.paddingBottom,
                paddingRight: activeRobotInstance?.id ? '114px' : undefined,
              }}
            />
            
            {/* Instance context sits inside the composer, clear of the bottom toolbar. */}
            <div className={cn("absolute right-3 top-3 z-10", isEmptyState && "right-4 top-4")}>
              <InstanceContextUsage instanceId={activeRobotInstance?.id} siteId={currentSite?.id} />
            </div>

            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />
            
            {/* Context selector button in bottom left */}
            <div className={cn("absolute z-50", isEmptyState ? "bottom-[18px] left-[18px]" : "bottom-[15px] left-[15px]")}>
              <div className={cn("flex items-center gap-2", styles.tools)}>
                <ActivitySelector
                  selectedActivity={selectedActivity}
                  onActivityChange={onActivityChange}
                />
                {selectedActivity !== 'robot' && (
                  <SkillSelector siteId={currentSite?.id} value={skillSelection} onChange={onSkillSelectionChange} disabled={disabled} />
                )}
                {connectorSelector && <ConnectorSelector key={connectorSelector.scope} {...connectorSelector}
                  siteId={currentSite?.id} disabled={disabled} />}
                
                <MediaParametersToolbar
                  selectedActivity={selectedActivity}
                  imageParameters={imageParameters}
                  videoParameters={videoParameters}
                  audioParameters={audioParameters}
                  onImageParameterChange={onImageParameterChange}
                  onVideoParameterChange={onVideoParameterChange}
                  onAudioParameterChange={onAudioParameterChange}
                  isBrowserVisible={isBrowserVisible}
                />
                
                <ContextSelectorModal 
                  selectedContext={selectedContext}
                  onContextChange={onContextChange}
                  isBrowserVisible={isBrowserVisible}
                  hideChips={true}
                />
              </div>
            </div>
            
            {/* Composer actions on the right */}
            <div
              className={cn("absolute flex items-center gap-2", isEmptyState ? "bottom-[18px] right-[18px]" : "bottom-[15px] right-[15px]")}
              style={{ zIndex: 51 }}
            >
              {activeRobotInstance?.id && (
                <AddSecretDialog
                  key={activeRobotInstance.id}
                  instanceId={activeRobotInstance.id}
                  onSecretCreated={() => {}}
                  trigger={
                    <Button type="button" size="icon" variant="ghost"
                      className="h-[35.1px] w-[35.1px] rounded-full text-muted-foreground hover:text-foreground hover:bg-accent"
                      title={t('layout.topbar.addSecret') || 'Add Secret'}>
                      <Key className="h-4.5 w-4.5" />
                      <span className="sr-only">{t('layout.topbar.addSecret') || 'Add Secret'}</span>
                    </Button>
                  }
                />
              )}
              <Button 
                type="button"
                size="icon"
                variant="ghost"
                disabled={disabled || isUploading || !activeRobotInstance?.id}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-[9999px] h-[35.1px] w-[35.1px] transition-all duration-200 ${
                  !disabled && !isUploading && activeRobotInstance?.id
                    ? 'text-muted-foreground hover:text-foreground hover:bg-accent'
                    : 'text-muted-foreground opacity-50 hover:bg-transparent'
                }`}
                title={!activeRobotInstance?.id ? 'Start a conversation first to attach files' : 'Attach file'}
              >
                <Plus className="h-4.5 w-4.5" />
                <span className="sr-only">Attach file</span>
              </Button>
              
              <Button 
                type="submit" 
                size="icon"
                disabled={disabled || !hasInput}
                className="h-[35.1px] w-[35.1px] shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:opacity-50"
              >
                <ArrowUp className="h-4.5 w-4.5" />
                <span className="sr-only">Send</span>
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

export const MessageInput = React.memo(MessageInputComponent)
