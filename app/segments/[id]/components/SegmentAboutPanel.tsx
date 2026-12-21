"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog"
import { Calendar, DollarSign, FileText, Globe, Tag, Trash2, Users } from "@/app/components/ui/icons"
import { Input } from "@/app/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Textarea } from "@/app/components/ui/textarea"
import { PropertyRow } from "@/app/leads/components/PropertyRow"
import { deleteSegment, updateSegment } from "../../actions"
import type { Segment } from "../types"

const audiences: Record<string, string> = {
  b2b: "B2B", b2c: "B2C", b2g: "B2G", c2c: "C2C", d2c: "D2C", saas: "SaaS users",
  enterprise: "Enterprise", smb: "Small-medium business", startup: "Startup", mixed: "Mixed / multiple",
}
const languages: Record<string, string> = {
  en: "English", es: "Spanish", fr: "French", de: "German", pt: "Portuguese", it: "Italian", other: "Other",
}

type Field = "name" | "description" | "audience" | "language" | "size" | "url"
interface Props {
  segment: Segment
  onUpdate: (changes: Partial<Pick<Segment, Field>>) => void
}

function validateUrl(value: string) {
  if (!value.trim()) return null
  try {
    const url = new URL(value)
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return null
  } catch {
    return "Enter a complete website URL."
  }
  return "Use an HTTP or HTTPS URL without credentials."
}

export function SegmentAboutPanel({ segment, onUpdate }: Props) {
  const [confirming, setConfirming] = useState(false)
  const router = useRouter()

  const edit = (field: Field) => async (draft: string) => {
    const value = draft.trim() || null
    const result = await updateSegment({ segmentId: segment.id, data: { [field]: value } })
    if (result.error || !result.segment) throw new Error("Segment update failed")
    onUpdate({ [field]: result.segment[field] })
  }

  async function remove() {
    try {
      const result = await deleteSegment(segment.id)
      if (!result.success) throw new Error("Segment deletion failed")
      toast.success("Segment deleted")
      router.push("/segments")
    } catch (error) {
      toast.error("Could not delete segment")
      throw error
    }
  }

  function choice(field: "audience" | "language", label: string, options: Record<string, string>) {
    const value = segment[field] || ""
    // Legacy audience profiles may contain targeting data rather than a category.
    const profile = typeof value !== "string" || /^[\s]*[\[{]/.test(value)
    return (
      <PropertyRow label={label} icon={field === "language" ? <Globe /> : <Tag />}
        value={profile ? "Audience profile" : Object.hasOwn(options, value) ? options[value] : value}
        empty={!value} showEmpty readOnly={profile} editValue={profile ? "" : value}
        onCommit={edit(field)} saveOnEnter={false}
        renderEditor={(draft, setDraft) => (
          <Select value={draft} onValueChange={setDraft}>
            <SelectTrigger aria-label={label} className="h-8"><SelectValue placeholder="Select" /></SelectTrigger>
            <SelectContent>
              {Object.entries(options).map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
            </SelectContent>
          </Select>
        )} />
    )
  }

  return (
    <div className="min-w-0 space-y-4 pb-4">
      <div className="grid min-w-0">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-3">About</h2>
        <PropertyRow icon={<Tag />} label="Name" value={segment.name} editValue={segment.name}
          onCommit={edit("name")} validate={value => value.trim() ? null : "Enter a name."}
          renderEditor={(draft, setDraft) => <Input autoFocus aria-label="Name" value={draft} onChange={e => setDraft(e.target.value)} />} />
        <PropertyRow icon={<FileText />} label="Description" value={segment.description} multiline
          empty={!segment.description} showEmpty editValue={segment.description || ""} saveOnEnter={false}
          onCommit={edit("description")}
          renderEditor={(draft, setDraft) => <Textarea autoFocus aria-label="Description" value={draft} onChange={e => setDraft(e.target.value)} />} />
        {choice("audience", "Audience", audiences)}
        {choice("language", "Language", languages)}
        <PropertyRow icon={<Users />} label="Estimated size" value={segment.size} showEmpty
          empty={segment.size == null || segment.size === ""} editValue={String(segment.size ?? "")}
          onCommit={edit("size")}
          validate={value => /^\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? null : "Enter a non-negative whole number."}
          renderEditor={(draft, setDraft) => <Input autoFocus aria-label="Estimated size" type="text" inputMode="numeric" value={draft} onChange={e => setDraft(e.target.value)} />} />
        {segment.estimated_value != null && (
          <PropertyRow icon={<DollarSign />} label="Est. value" value={segment.estimated_value.toLocaleString()} />
        )}
      </div>
      <div className="grid min-w-0 border-t border-border/50 pt-4">
        <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-3">Attribution</h3>
        <PropertyRow icon={<Calendar />} label="Tracking" value={segment.is_active ? "Included in marketing cycles" : "Paused"} multiline />
        <PropertyRow icon={<Globe />} label="Tracking URL" value={segment.url} empty={!segment.url} showEmpty
          copyValue={segment.url || undefined} editValue={segment.url || ""} onCommit={edit("url")}
          validate={validateUrl}
          renderEditor={(draft, setDraft) => <Input autoFocus aria-label="Tracking URL" type="url" value={draft} onChange={e => setDraft(e.target.value)} />} />
        <PropertyRow icon={<Tag />} label="Segment ID" value={segment.id} copyValue={segment.id} />
        <p className="mt-2 text-xs leading-5 text-muted-foreground">Track visitors with the URL above or add <code className="break-all">?segment_id={segment.id}</code> to your link.</p>
      </div>
      <div className="border-t border-border/50 pt-3">
        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirming(true)}>
          <Trash2 className="mr-2 h-4 w-4" />Delete segment
        </Button>
        <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Delete segment?" variant="destructive"
          description={`Permanently delete “${segment.name}”? This cannot be undone.`} confirmLabel="Delete segment" onConfirm={remove} />
      </div>
    </div>
  )
}