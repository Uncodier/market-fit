'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/app/components/ui/alert-dialog'
import type { CanvasHint } from '@/app/robots/canvas-chat-context'

type Clip = { layer: string; name: string; duration: number }
type Mode = NonNullable<CanvasHint['speech']>['mode'] | 'ask'

// This hint only opens a confirmation. Never authorize a charge from a keyword.
export function requestsSpeech(message: string) {
  return /\b(?:transcri(?:b\w*|p\w*)|captions?|captioning|subtitulos?|subtit(?:le[sd]?|ling|ula\w*))\b/i.test(message.normalize('NFD').replace(/\p{M}/gu,''))
}

export function useTranscriptionConfirmation(binding: string, transcription: boolean) {
  const [offer, setOffer] = useState<{ binding: string; clip: Clip }>()
  const clip = offer?.binding === binding ? offer.clip : undefined
  const pending = useRef<((mode?: Mode) => void) | null>(null)
  const live = useRef<string | null>(null)
  useLayoutEffect(() => {
    live.current = binding
    return () => { live.current = null; pending.current?.(); pending.current = null }
  }, [binding])
  const confirm = useCallback((video: Clip) => new Promise<Mode>((resolve, reject) => {
    if (live.current !== binding || pending.current) return reject(Error('The editor changed. Check the clip and try again.'))
    pending.current = mode => mode ? resolve(mode) : reject(new DOMException('Transcription cancelled.', 'AbortError'))
    setOffer({ binding, clip: video })
  }), [binding])
  function finish(mode?: Mode) {
    const complete = pending.current
    pending.current = null
    setOffer(undefined)
    complete?.(mode)
  }
  const dialog = clip && <AlertDialog open onOpenChange={open => { if (!open) finish() }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{transcription ? 'Transcribe this clip?' : 'Transcription is unavailable'}</AlertDialogTitle>
        {transcription ? <AlertDialogDescription>
          Send audio from “{clip.name}” ({Math.ceil(clip.duration / 1000)} seconds) to Azure for transcription.
          This costs up to {(Math.ceil(clip.duration / 30000) / 10).toFixed(1)} credits, even if the edit fails.
          Choose a style to save captions visible to Canvas readers, or get just the transcript in this chat.
          To ask a question or edit existing text without transcribing, choose “Ask only”.
        </AlertDialogDescription> : <AlertDialogDescription>
          Check your access to Canvas and Assets, or ask Robots to use timed text you provide. No audio will be sent.
        </AlertDialogDescription>}
      </AlertDialogHeader>
      <AlertDialogFooter className="flex-wrap gap-2">
        <AlertDialogCancel onClick={() => finish()}>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={() => finish('ask')}>Ask only</AlertDialogAction>
        {transcription && <>
          <AlertDialogAction onClick={() => finish('transcript')}>Transcript only</AlertDialogAction>
          <AlertDialogAction onClick={() => finish('classic')}>Classic captions</AlertDialogAction>
          <AlertDialogAction onClick={() => finish('bold')}>Bold captions</AlertDialogAction>
        </>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  return { confirm, dialog }
}