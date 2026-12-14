import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog, DialogBody, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { CanvasDialogContent, CanvasOverlayButton } from './CanvasOverlay'
import { CanvasField } from './CanvasField'
import { canvasImageAccept, uploadCanvasImage, type ImageUploadTarget } from './canvas-image-upload'

type UploadedImage = Awaited<ReturnType<typeof uploadCanvasImage>>
type Props = {
  target: ImageUploadTarget; canEdit: boolean; onInsert: (image: UploadedImage) => void; onClose: () => void; restoreFocus: () => void
}

export function InsertImageDialog({ target, canEdit, onInsert, onClose, restoreFocus }: Props) {
  const [choice, setChoice] = useState<{ file: File; key: string; uploaded?: UploadedImage }>()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const current = useRef({ canEdit, onInsert, onClose })
  useLayoutEffect(() => { current.current = { canEdit, onInsert, onClose } }, [canEdit, onInsert, onClose])
  useLayoutEffect(() => () => request.current?.abort(), [])

  async function submit() {
    if (!canEdit || !choice || request.current) return
    const controller = new AbortController(), timeout = AbortSignal.timeout(120_000)
    const signal = AbortSignal.any([controller.signal, timeout])
    request.current = controller
    setBusy(true); setError('')
    try {
      const uploaded = choice.uploaded ?? await uploadCanvasImage(choice.file, choice.key, target, signal)
      signal.throwIfAborted()
      setChoice({ ...choice, uploaded })
      if (!current.current.canEdit) throw new Error('The image is saved, but this Canvas is not editable right now.')
      current.current.onInsert(uploaded)
      current.current.onClose()
    } catch (cause) {
      if (!controller.signal.aborted) setError(timeout.aborted ? 'Could not confirm the upload. Retry the same image.'
        : cause instanceof Error ? cause.message : 'Could not insert the image.')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <CanvasDialogContent busy={busy} onCloseAutoFocus={event => { event.preventDefault(); restoreFocus() }}>
      <DialogHeader>
        <DialogTitle>Insert image</DialogTitle>
        <DialogDescription>Choose a static PNG, JPEG, or WebP image up to 8 MiB.
          {'demoSite' in target ? ' Your image stays in this browser session.' : ' The image appears in the viewer after the Canvas is saved.'}
        </DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={event => { event.preventDefault(); void submit() }}>
        <DialogBody className="space-y-2">
          <CanvasField label="Choose an image" error={error}>{control => <Input {...control} type="file" accept={canvasImageAccept} disabled={busy || !canEdit} onChange={event => {
            const file = event.currentTarget.files?.[0]
            setChoice(file ? { file, key: crypto.randomUUID() } : undefined); setError('')
          }}/>}</CanvasField>
        </DialogBody>
        <DialogFooter>
          <CanvasOverlayButton type="button" disabled={busy} onClick={onClose}>Cancel</CanvasOverlayButton>
          <CanvasOverlayButton type="submit" disabled={!choice || busy || !canEdit}>{busy ? 'Preparing image…' : 'Insert image'}</CanvasOverlayButton>
        </DialogFooter>
      </DialogForm>
    </CanvasDialogContent>
  </Dialog>
}