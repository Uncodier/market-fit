'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { toast } from 'sonner'
import { Button } from './button'
import { Microphone } from './icons'

type Recognition = {
  lang: string
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

type Props = {
  textareaRef: RefObject<HTMLTextAreaElement | null>; disabled?: boolean; screenBound?: boolean
  dictateLabel?: string; stopLabel?: string
}

function useDictation({ textareaRef, disabled, dictateLabel = 'Dictate a request', stopLabel = 'Stop dictation' }: Props) {
  const session = useRef<Recognition | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [phase, setPhase] = useState<'idle' | 'starting' | 'listening' | 'finishing'>('idle')

  useEffect(() => {
    const input = textareaRef.current
    function cancel() {
      const recognition = session.current
      session.current = null
      recognition?.abort()
      setPhase('idle')
    }
    function handleBlur(event: FocusEvent) {
      // Permission prompts and the Stop control can both take textarea focus.
      if (event.relatedTarget && event.relatedTarget !== buttonRef.current) cancel()
    }
    input?.addEventListener('blur', handleBlur)
    input?.form?.addEventListener('submit', cancel)
    return () => {
      input?.removeEventListener('blur', handleBlur)
      input?.form?.removeEventListener('submit', cancel)
      cancel()
    }
  }, [textareaRef, disabled])

  function toggle() {
    if (session.current) {
      if (phase !== 'finishing') { setPhase('finishing'); session.current.stop() }
      return
    }
    const input = textareaRef.current
    if (!input || disabled || input.disabled || input.readOnly) return
    const browser = window as SpeechWindow
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Speech) { toast.error('Voice input is not supported in this browser. You can still type your request.'); return }
    try {
      const recognition = new Speech()
      session.current = recognition
      recognition.lang = navigator.language
      recognition.interimResults = true
      let transcript = ''
      recognition.onstart = () => {
        if (session.current === recognition) setPhase(current => current === 'starting' ? 'listening' : current)
      }
      recognition.onresult = ({ results }) => {
        if (session.current !== recognition) return
        // Results are cumulative. Replace hypotheses instead of appending each
        // revision; some engines stop with only an interim result or an empty list.
        const latest = Array.from(results, result => result[0]?.transcript.trim()).filter(Boolean).join(' ')
        if (latest) transcript = latest
      }
      recognition.onend = () => {
        if (session.current !== recognition) return
        session.current = null
        setPhase('idle')
        if (textareaRef.current !== input || input.disabled || input.readOnly) return
        if (!transcript) { toast.error('No speech was recognized. Check your microphone and try again.'); return }
        const start = input.selectionStart, end = input.selectionEnd
        const prefix = /\S$/.test(input.value.slice(0, start)) ? ' ' : ''
        const suffix = /^\S/.test(input.value.slice(end)) ? ' ' : ''
        const insertion = prefix + transcript + suffix
        if (input.hasAttribute('maxlength') && input.maxLength >= 0 && input.value.length - (end - start) + insertion.length > input.maxLength) {
          toast.error('The dictated text exceeds the character limit.'); return
        }
        input.setRangeText(insertion, start, end, 'end')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      recognition.onerror = ({ error }) => {
        if (session.current !== recognition) return
        if (error === 'no-speech' && transcript) { recognition.onend?.(); return }
        session.current = null
        setPhase('idle')
        toast.error(error === 'not-allowed' ? 'Allow microphone access to dictate a request.' : 'Could not hear your request. Try again or type it instead.')
      }
      input.focus()
      setPhase('starting')
      recognition.start()
    } catch {
      session.current = null
      setPhase('idle')
      toast.error('Could not start voice input. Check your microphone and try again.')
    }
  }

  const active = phase !== 'idle'
  const label = active ? stopLabel : dictateLabel
  return { active, phase, label, toggle, buttonRef }
}

export function DictationButton(props: Props) {
  const { disabled, screenBound } = props
  const { active, phase, label, toggle, buttonRef } = useDictation(props)
  return <div className="relative shrink-0">
    <span role="status" className="pointer-events-none absolute bottom-full right-0 z-10 mb-1 whitespace-nowrap">
      {active && <span className="flex items-center gap-1.5 rounded-full border bg-background px-2 py-1 text-xs text-foreground shadow-sm">
        {phase === 'listening' && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-600 motion-safe:animate-pulse" />}
        {phase === 'starting' ? 'Starting microphone…' : phase === 'listening' ? 'Listening…' : 'Finishing dictation…'}
      </span>}
    </span>
    <Button ref={buttonRef} type="button" variant="ghost" size="icon" disabled={disabled} aria-pressed={active}
    aria-label={label} title={label} data-permission={screenBound ? 'allow' : undefined}
    className="h-9 w-9 shrink-0 rounded-full text-muted-foreground aria-pressed:bg-accent aria-pressed:text-red-600"
    onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); toggle() }}>
    <Microphone />
    </Button>
  </div>
}