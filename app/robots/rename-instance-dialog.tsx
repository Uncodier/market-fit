import { useLayoutEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Input } from "@/app/components/ui/input"

interface Props {
  name: string
  onClose: () => void
  onRename: (name: string, signal: AbortSignal) => Promise<void>
}

export function RenameInstanceDialog({ name, onClose, onRename }: Props) {
  const [draft, setDraft] = useState(name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [])
  const trimmed = draft.trim()
  const canSave = trimmed !== "" && trimmed !== name.trim()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canSave || pending.current) return
    const request = new AbortController()
    pending.current = request
    setSaving(true)
    setError('')
    try {
      await onRename(trimmed, request.signal)
      if (!request.signal.aborted) onClose()
    } catch {
      if (!request.signal.aborted) setError('The rename could not be confirmed. Refresh to check the current name.')
    } finally {
      pending.current = null
      if (!request.signal.aborted) setSaving(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
    <DialogContent size="sm" busy={saving}>
      <DialogHeader>
        <DialogTitle>Rename instance</DialogTitle>
        <DialogDescription className="sr-only">Choose a new name for this instance.</DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={save}>
        <DialogBody className="grid gap-2">
          <label htmlFor="instance-name" className="text-sm font-medium">Name</label>
          <Input id="instance-name" autoFocus disabled={saving} value={draft} onChange={event => setDraft(event.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!canSave || saving}>{saving ? 'Saving…' : 'Save name'}</Button>
        </DialogFooter>
      </DialogForm>
    </DialogContent>
  </Dialog>
}