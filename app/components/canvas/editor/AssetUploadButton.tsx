import { useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { Plus } from '@/app/components/ui/icons'

export function AssetUploadButton({ accept, busy, available = true, onFile }: {
  accept?: string; busy: boolean; available?: boolean; onFile: (file: File) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false), [dragging, setDragging] = useState(false), [error, setError] = useState('')
  function changeOpen(next: boolean) { setOpen(next); setDragging(false); setError('') }
  function choose(files: FileList | null) {
    if (!available || busy || !files?.length) return
    if (files.length !== 1) { setError('Choose one file at a time.'); return }
    changeOpen(false)
    onFile(files[0])
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={busy}><Plus size={16} aria-hidden />Add asset</Button></DialogTrigger>
    <DialogContent onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <DialogHeader><DialogTitle>Add asset</DialogTitle><DialogDescription>{available ? 'Drag and drop a file or choose one from your device.' : 'File uploads are not enabled for you in this workspace.'}</DialogDescription></DialogHeader>
      {available && <DialogBody>
        <input ref={picker} type="file" hidden aria-label="Choose a file to upload" accept={accept} onChange={event => choose(event.currentTarget.files)} />
        <button type="button" className={`w-full rounded-lg border-2 border-dashed p-8 text-sm font-medium ${dragging ? 'border-primary bg-muted' : 'border-border'}`}
          onClick={() => picker.current?.click()} onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files) }}>Choose a file</button>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </DialogBody>}
    </DialogContent>
  </Dialog>
}
