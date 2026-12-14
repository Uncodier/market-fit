import { useState, type ReactNode } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { cn } from "@/lib/utils"
import { Badge, type BadgeProps } from "../ui/badge"
import { Button } from "../ui/button"
import { PlusCircle, Trash2 } from "../ui/icons"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import type { SiteFormValues } from "./form-schema"

interface BrandListFieldProps {
  name:
    | "branding.personality_traits"
    | "branding.emotions_to_evoke"
    | "branding.do_list"
    | "branding.dont_list"
    | "branding.preferred_phrases"
    | "branding.forbidden_words"
  label: string
  description: string
  placeholder: string
  labelIcon?: ReactNode
  badgeIcon?: ReactNode
  badgeVariant?: BadgeProps["variant"]
  badgeClassName?: string
}

export function BrandListField({
  name, label, description, placeholder, labelIcon, badgeIcon, badgeVariant = "secondary", badgeClassName,
}: BrandListFieldProps) {
  const { control, getValues, setValue } = useFormContext<SiteFormValues>()
  const items = useWatch({ control, name }) || []
  // null closes the editor; an empty string is an open, blank draft.
  const [draft, setDraft] = useState<string | null>(null)
  const updateItems = (next: string[]) => setValue(name, next, { shouldDirty: true, shouldValidate: true })

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor={name} className={cn("text-sm font-medium text-foreground", labelIcon && "flex items-center gap-2")}>
            {labelIcon}{label}
          </Label>
          <p id={`${name}-description`} className="text-sm text-gray-500">{description}</p>
        </div>
        <Button
          type="button" variant="outline" size="sm" className="flex-shrink-0"
          onClick={() => setDraft(draft ?? "")}
        >
          <PlusCircle className="mr-2 h-4 w-4" />
          Add
        </Button>
      </div>
      {draft !== null && (
        <div className="flex items-center gap-2">
          <Input
            id={name}
            aria-describedby={`${name}-description`}
            placeholder={placeholder}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return
              event.preventDefault()
              const value = draft.trim()
              if (!value) return
              updateItems([value, ...(getValues(name) || [])])
              setDraft(null)
            }}
            className="flex-1"
            autoFocus
          />
          <Button
            type="button" variant="ghost" size="sm" className="flex-shrink-0"
            aria-label={`Cancel adding to ${label}`} onClick={() => setDraft(null)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={index} className="flex items-center gap-3">
            <Badge variant={badgeVariant} className={cn("flex-1 justify-start gap-2 py-2 px-3", badgeClassName)}>
              {badgeIcon}{item}
            </Badge>
            <Button
              type="button" variant="ghost" size="sm"
              aria-label={`Remove ${item}`}
              className="flex-shrink-0 h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
              onClick={() => updateItems((getValues(name) || []).filter((_, i) => i !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
