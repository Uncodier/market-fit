import { useRef } from 'react'
import { Button } from '@/app/components/ui/button'
import { Plus } from '@/app/components/ui/icons'

/** A picker only; the conversation that owns the draft decides how files may be used. */
export function ComposerAttachment({ onFiles, disabled, title = 'Attach file', accept, multiple, draftOnly }: {
  onFiles?: (files: File[]) => void; disabled?: boolean; title?: string; accept?: string; multiple?: boolean; draftOnly?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-full text-muted-foreground" aria-label="Attach file" title={title}
      disabled={disabled || !onFiles} data-permission={draftOnly ? 'allow' : undefined} onClick={() => input.current?.click()}>
      <Plus className="h-4.5 w-4.5" aria-hidden />
      <span className="sr-only">Attach file</span>
    </Button>
    {/* Keep Safari's direct-child input positioning rules off the composer toolbar. */}
    {onFiles && <div hidden>
      <input ref={input} type="file" disabled={disabled} multiple={multiple} accept={accept} aria-label={title} onChange={event => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        if (!disabled && files.length) onFiles(files)
      }} />
    </div>}
  </>
}