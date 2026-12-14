import { useLayoutEffect, useRef, type RefObject } from 'react'
import { toast } from 'sonner'
import { ComposerAttachment } from './ComposerAttachment'

/** A private screen turn accepts text, not shared instance assets. Show the contents in the editable draft before sending. */
export function DraftTextAttachment({ textareaRef, disabled, onDraft }: {
  textareaRef: RefObject<HTMLTextAreaElement | null>; disabled: boolean; onDraft: (value: string) => void
}) {
  const latest = useRef(0)
  useLayoutEffect(() => () => { latest.current++ }, [disabled])
  async function read([file]: File[]) {
    const input = textareaRef.current, seq = ++latest.current
    if (!file || !input || input.disabled || disabled) return
    const current = () => seq === latest.current && textareaRef.current === input && !input.disabled && input.isConnected
    if (!/\.(txt|md|csv|json)$/i.test(file.name) || file.size > input.maxLength * 4) {
      toast.error('Choose a small UTF-8 text, Markdown, CSV or JSON file that fits in the message.'); return
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!current()) return
      if (!text.trim() || /[\u0000-\u0008\u000e-\u001f]/u.test(text)) throw new Error('Not a text document')
      const block = `File: ${file.name}\n${text}`
      const next = input.value ? `${input.value}\n\n${block}` : block
      if (next.length > input.maxLength) { toast.error('The file and your draft exceed the message character limit.'); return }
      onDraft(next)
      input.focus({ preventScroll: true })
    } catch { if (current()) toast.error('Could not read this file as UTF-8 text.') }
  }
  return <ComposerAttachment draftOnly disabled={disabled} accept=".txt,.md,.csv,.json" onFiles={read} title="Add a text file to your draft" />
}