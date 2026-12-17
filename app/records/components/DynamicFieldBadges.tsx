import { useScopedPreviewState } from "../hooks/useScopedPreviewState"
import { relationValueIds } from "../lib/relation-values"
import { buildPreviewRequests, fieldPreviewKey, fetchPreviewBatches } from "../lib/entity-preview-request"
import React, { useEffect, useState, useMemo } from "react"
import { RecordItem, resolveRelationsForSidebar } from "../actions"
import { MapPin, ImageIcon, LinkIcon } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { publicPromptImageUrl } from "@/app/lib/image-utils"
import { useUserData } from "@/app/hooks/use-user-data"
import { RecordMemberAvatar } from "./RecordMemberAvatar"
import { selectFieldValues } from "../lib/field-values"
import { RecordSelectChip, RecordSelectChips } from "./RecordSelectChip"

interface DynamicFieldBadgesProps {
  record: RecordItem
  className?: string
  limit?: number
  ignoreFields?: string[]
  hideTeamMembers?: boolean
  boardLabels?: Record<string, string>
}

const NO_TEMPLATE_FIELDS: NonNullable<RecordItem["category"]>["template_fields"] = []
const NO_IGNORED_FIELDS: string[] = []

export function DynamicFieldBadges({ record, className, limit = 5, ignoreFields = NO_IGNORED_FIELDS, hideTeamMembers, boardLabels }: DynamicFieldBadgesProps) {
  const [localLabels, setResolvedRelations] = useScopedPreviewState<Record<string, string>>(record.site_id, {})
  const resolvedRelations = boardLabels ?? localLabels
  const [isResolving, setIsResolving] = useState(false)
  const { userData } = useUserData(hideTeamMembers ? [] : Object.keys(resolvedRelations)
    .filter(key => key.startsWith("team_member:"))
    .map(key => key.slice("team_member:".length)), record.site_id)

  const templateFields = record.category?.template_fields ?? NO_TEMPLATE_FIELDS
  
  const displayableFields = useMemo(() => {
    return templateFields.filter(f => {
      if (f.hidden || ignoreFields.includes(f.name)) return false
      const type = f.type
      if (hideTeamMembers && type === 'relation' && f.relationTarget === 'team_member') return false
      const hasValue = type === "relation" ? relationValueIds(f, record.relations?.[f.name]).length : record.data?.[f.name]
      if (type === "select") return f.multiple ? selectFieldValues(hasValue).length > 0 : typeof hasValue === "string" && hasValue !== ""
      const isDisplayableType = type === 'location' || type === 'file' || type === 'relation' || f.aiPreview?.enabled
      return isDisplayableType && hasValue
    }).slice(0, limit)
  }, [templateFields, record, limit, ignoreFields, hideTeamMembers])

  useEffect(() => {
    if (boardLabels) return
    let active = true
    setResolvedRelations({})
    setIsResolving(false)
    const requests = buildPreviewRequests(displayableFields, record.relations || {})
    if (record.site_id && requests.length) {
      setIsResolving(true)
      fetchPreviewBatches(requests, record.site_id, resolveRelationsForSidebar).then(resolved => {
        if (active) { setResolvedRelations(resolved); setIsResolving(false) }
      })
    }
    return () => { active = false }
  }, [boardLabels, displayableFields, record.relations, record.site_id, setResolvedRelations])

  if (displayableFields.length === 0) return null

  return (
    <div className={cn("flex flex-wrap gap-1.5 mt-2", className)}>
      {displayableFields.map(field => {
        const type = field.type
        const value = record.data?.[field.name]
        if (type === "select") return field.multiple
          ? <RecordSelectChips key={field.id} field={field} values={selectFieldValues(value)} />
          : <RecordSelectChip key={field.id} field={field} value={value} />
        const ids = relationValueIds(field, record.relations?.[field.name])
        if (type === "relation" && field.relationTarget === "team_member") {
          return ids.map(id => {
            const label = resolvedRelations[fieldPreviewKey(field, id)]
            return <RecordMemberAvatar key={`${field.id}:${id}`} name={label} src={label ? userData[id]?.avatar_url : undefined} />
          })
        }

        let icon = null
        let text = null
        let imageUrl = null

        if (field.aiPreview?.enabled && value) {
            const prompt = (field.aiPreview.promptTemplate || "Generate an image about: {value}").replace(/{value}/g, String(value))
            imageUrl = publicPromptImageUrl(prompt, 64)
            text = field.name
        } else if (type === 'location' && value) {
          icon = <MapPin className="w-3 h-3 text-muted-foreground/80 shrink-0" />
          text = value
        } else if (type === 'file' && value) {
          icon = <ImageIcon className="w-3 h-3 text-muted-foreground/80 shrink-0" />
          text = typeof value === 'string' ? value.split('/').pop() : 'File'
          
          if (typeof value === 'string' && value.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i)) {
              imageUrl = value
          }

        } else if (type === 'relation' && ids.length) {
          icon = <LinkIcon className="w-3 h-3 text-muted-foreground/80 shrink-0" />
          text = ids.map(id => resolvedRelations[fieldPreviewKey(field, id)] || (isResolving ? "..." : "Unavailable link")).join(", ")
        } else {
            return null
        }

        return (
          <div 
            key={field.id}
            className="flex items-center gap-1.5 px-1.5 py-[3px] rounded-md bg-muted/40 text-muted-foreground border border-border/50 hover:bg-muted/60 transition-colors cursor-default max-w-full"
            title={text}
          >
            {imageUrl ? (
               // eslint-disable-next-line @next/next/no-img-element
               <img src={imageUrl} alt={field.name} className="w-4 h-4 rounded-sm object-cover bg-muted shrink-0" loading="lazy" />
            ) : icon}
            <span className="text-[11px] font-medium leading-none truncate max-w-[140px]">
              {text}
            </span>
          </div>
        )
      })}
    </div>
  )
}
