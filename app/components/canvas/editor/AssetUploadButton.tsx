import { useRef } from 'react'
import { Plus } from '@/app/components/ui/icons'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'

export function AssetUploadButton({ label, accept, busy, onFile }: {
  label: string; accept?: string; busy: boolean; onFile: (file: File) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  return <>
    <input ref={picker} type="file" hidden aria-label="Choose a file to upload" accept={accept} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file && !busy) onFile(file)
    }} />
    <ToolbarIconButton label={label} variant="outline" className="h-8 w-8" disabled={busy} onClick={() => picker.current?.click()}>
      <Plus size={16} aria-hidden />
    </ToolbarIconButton>
  </>
}