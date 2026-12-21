"use client"

import { toast } from "sonner"
import { EntityAvatar } from "@/app/components/documents/document-list"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { useInlineIdentityEdit } from "@/app/hooks/use-inline-identity-edit"
import { updateSegment } from "../../actions"
import type { Segment } from "../types"

interface HeaderProps {
  segment: Segment
  onRename: (name: string) => void
}

export function SegmentIdentityHeader({ segment, onRename }: HeaderProps) {
  const { editing, inputProps, buttonRef, startEditing, error, errorId } = useInlineIdentityEdit({
    value: segment.name,
    onSave: async name => {
      const result = await updateSegment({ segmentId: segment.id, data: { name } })
      if (result.error || !result.segment) return { error: "Could not rename segment" }
      onRename(result.segment.name)
    },
    errorMessage: "Failed to update name. Press Enter to retry or Escape to cancel.",
    onError: () => toast.error("Failed to update segment name"),
  })
  const created = segment.created_at && new Date(segment.created_at).toLocaleDateString()

  return (
    <div className="flex items-start gap-3 min-w-0">
      <EntityAvatar name={segment.name} className="h-11 w-11 text-sm" />
      <div className="min-w-0">
        {editing ? (
          <Input autoFocus aria-label="Segment name" {...inputProps} className="h-8 text-xl font-semibold max-w-sm" />
        ) : (
          <h1 className="text-xl font-semibold leading-tight truncate" aria-label={segment.name}>
            <Button type="button" variant="ghost" ref={buttonRef} aria-label="Edit segment name"
              onClick={startEditing} title={segment.name}
              className="block max-w-full text-xl font-semibold leading-tight text-left truncate cursor-text rounded-md border-0 bg-transparent px-1 py-0 -mx-1 hover:bg-muted/50 hover:text-inherit active:scale-100">
              {segment.name}
            </Button>
          </h1>
        )}
        {error && <p id={errorId} role="alert" className="text-xs text-destructive mt-1">{error}</p>}
        <p className="text-sm text-muted-foreground truncate mt-0.5">{segment.description || "Audience segment"}</p>
        {created && <p className="text-xs text-muted-foreground/80 mt-1">Created {created}</p>}
      </div>
    </div>
  )
}
