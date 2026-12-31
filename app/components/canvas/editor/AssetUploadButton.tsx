import { useRef, useState } from 'react'
import { formatFileSize } from '@/app/assets/components/asset-utils'
import { canvasAssetLabel } from '@/lib/canvas/asset-label'
import { assetKind } from '@/lib/canvas/source-formats'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { Plus } from '@/app/components/ui/icons'
import { IconAction } from './controls'

export function AssetUploadButton({ accept, busy, onFile, instructions, validate }: {
  accept?: string; busy: boolean; onFile: (file: File) => void; instructions?:string; validate?: (file: File) => string | null
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false), [dragging, setDragging] = useState(false), [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const selectionError = file && validate?.(file)
  function changeOpen(next: boolean) { setOpen(next); setFile(null); setDragging(false); setError('') }
  function choose(files: FileList | null) {
    if (busy || !files?.length) return
    if (files.length !== 1) { setFile(null); setError('Choose one file at a time.'); return }
    setError(''); setFile(files[0])
  }
  function confirm() {
    if (!file || busy || selectionError) return
    changeOpen(false); onFile(file)
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><IconAction label="Add asset" data-permission="insert" disabled={busy}><Plus size={18}/></IconAction></DialogTrigger>
    <DialogContent onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <DialogHeader><DialogTitle>Add asset</DialogTitle><DialogDescription>{instructions ?? 'Drag and drop a file or choose one from your device.'}</DialogDescription></DialogHeader>
      <DialogBody>
        <input ref={picker} type="file" hidden aria-label="Choose a file to upload" accept={accept} onChange={event => { choose(event.currentTarget.files); event.currentTarget.value = '' }} />
        <button type="button" className={`w-full rounded-lg border-2 border-dashed p-8 text-sm font-medium ${dragging ? 'border-primary bg-muted' : 'border-border'}`}
          onClick={() => picker.current?.click()} onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files) }}>Choose a file</button>
        {file && <p role="status" className="mt-3 break-words text-sm"><span className="font-medium">{canvasAssetLabel(file.name, assetKind(file.type))}</span> · {formatFileSize(file.size)}</p>}
        {(error || selectionError) && <p role="alert" className="mt-2 text-sm text-destructive">{error || selectionError}</p>}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => picker.current?.click()}>Select file</Button>
        <Button type="button" disabled={!file || busy || !!selectionError} onClick={confirm}>Confirm</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
