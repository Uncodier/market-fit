import { useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { Settings } from "@/app/components/ui/icons"
import { updateRecordCategory, type RecordCategory } from "../../actions"
import { RecordSelectOptionsEditor } from "../../components/RecordSelectOptionsEditor"
import { recordFieldLabel } from "../../lib/field-values"
import { recordSelectOptionsError, type ValidatedTemplateField } from "../../lib/template-validation"

export function RecordSelectOptionsDialog({ category, field, onSaved }: {
  category: RecordCategory
  field: ValidatedTemplateField
  onSaved: (category: RecordCategory) => void
}) {
  // Keep the opening version: later renders must not rebase a stale options draft.
  const [draft, setDraft] = useState<{ category: RecordCategory; options: string[] } | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const label = recordFieldLabel(field)

  async function save() {
    if (!draft || pending.current) return
    const invalid = recordSelectOptionsError(draft.options)
    if (invalid) { setError(invalid); return }
    pending.current = true
    setSaving(true)
    setError("")
    try {
      const fields = draft.category.template_fields.map(item => item.id === field.id ? { ...item, options: draft.options } : item)
      const result = await updateRecordCategory(draft.category.id, { template_fields: fields }, draft.category.updated_at)
      if (!result.category) {
        setError(result.conflict ? "This category changed. Reload the record before editing its options again." : result.error || "Unable to save options.")
        return
      }
      onSaved(result.category)
      setDraft(null)
    } catch {
      setError("Unable to save options. Please try again.")
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <Dialog open={!!draft} onOpenChange={open => {
    if (pending.current) return
    setError("")
    setDraft(open ? { category, options: field.options ?? [] } : null)
  }}>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon" aria-label={`Edit options for ${label}`} title="Edit options" className="size-8 shrink-0 text-muted-foreground">
        <Settings className="size-4" aria-hidden />
      </Button>
    </DialogTrigger>
    {draft && <DialogContent size="sm" busy={saving}>
      <DialogHeader>
        <DialogTitle>Edit options for {label}</DialogTitle>
        <DialogDescription>These choices apply to all records in {draft.category.name}.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <fieldset disabled={saving} className="min-w-0">
          <RecordSelectOptionsEditor options={draft.options} onChange={options => { setDraft({ ...draft, options }); setError("") }} />
        </fieldset>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={() => setDraft(null)}>Cancel</Button>
        <Button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save options"}</Button>
      </DialogFooter>
    </DialogContent>}
  </Dialog>
}