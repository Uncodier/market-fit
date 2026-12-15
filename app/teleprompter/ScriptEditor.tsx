import { useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Textarea } from "@/app/components/ui/textarea"

export function ScriptEditor({ initialText, savedText, onSave, onApply, onClose }: {
  initialText: string
  savedText: string
  onSave?: (text: string) => Promise<void>
  onApply: (text: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(initialText)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const pending = useRef(false)
  const text = draft.trim()

  async function saveToContent() {
    if (!onSave || !text || pending.current) return
    pending.current = true
    setSaving(true)
    setError("")
    try {
      await onSave(text)
      onApply(text)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the script.")
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
      <DialogContent className="[&_[data-slot=dialog-close]]:h-12 [&_[data-slot=dialog-close]]:w-12 md:[&_[data-slot=dialog-close]]:h-8 md:[&_[data-slot=dialog-close]]:w-8 [&_[data-slot=dialog-close]]:ring-1 [&_[data-slot=dialog-close]]:ring-foreground/25">
        <DialogHeader>
          <DialogTitle>{initialText ? "Edit script" : "Write your script"}</DialogTitle>
          <DialogDescription>{onSave
            ? "Use your changes for this reading, or save them back to the content item."
            : "Type or paste the text you want to read. This script stays in this session."}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Textarea aria-label="Script text" placeholder="Type or paste your script here…" rows={12}
            value={draft} disabled={saving} onChange={event => setDraft(event.target.value)} />
          {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" className="ring-1 ring-foreground/25" disabled={saving} onClick={onClose}>Cancel</Button>
          {onSave && <Button variant="secondary" className="ring-1 ring-foreground/25" disabled={saving || !text || text === savedText}
            onClick={saveToContent}>{saving ? "Saving…" : "Save to content"}</Button>}
          <Button disabled={saving || !text} onClick={() => onApply(text)}>Use script</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}