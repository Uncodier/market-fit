"use client"

import { useLayoutEffect, useRef, type ComponentProps } from "react"
import { Textarea } from "@/app/components/ui/textarea"
import { DictationButton } from '@/app/components/ui/dictation-button'

const MIN_HEIGHT = 60

export function resizeImprentaTextarea(textarea: HTMLTextAreaElement): number {
  textarea.style.height = "0px"
  const nextHeight = Math.max(textarea.scrollHeight, MIN_HEIGHT)
  textarea.style.height = `${nextHeight}px`
  textarea.style.overflowY = "hidden"
  textarea.scrollTop = 0
  return nextHeight
}

export function ImprentaAutoResizeTextarea({
  onInput,
  dictation,
  ...props
}: ComponentProps<typeof Textarea> & { dictation?: { scope: string; disabled: boolean } }) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    if (textareaRef.current) resizeImprentaTextarea(textareaRef.current)
  }, [props.defaultValue, props.value])

  const field = (
    <Textarea
      {...props}
      ref={textareaRef}
      rows={1}
      onInput={(event) => {
        resizeImprentaTextarea(event.currentTarget)
        onInput?.(event)
      }}
    />
  )
  if (!dictation) return field
  return <div className="relative">
    {field}
    <div className="absolute right-1 top-1"><DictationButton key={dictation.scope} textareaRef={textareaRef} disabled={dictation.disabled} /></div>
  </div>
}
