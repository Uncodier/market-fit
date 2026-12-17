import { memo } from "react"
import { badgeVariants } from "@/app/components/ui/badge"
import { Archive, File, FileText, FileVideo, Image as ImageIcon, Speaker, TableRows } from "@/app/components/ui/icons"
import { canonicalPublicStorageUrl } from "@/lib/supabase/public-storage-url"
import { shortCellText, tableFilePreview, tableTextPreview } from "../lib/table-media-preview"
import { recordGeneratedCover } from "../lib/record-generated-cover"
import type { ValidatedTemplateField } from "../lib/template-validation"
import { RecordSelectChip } from "./RecordSelectChip"

const fileIcons = { document: FileText, archive: Archive, sheet: TableRows, audio: Speaker, video: FileVideo, file: File }
const chipClass = badgeVariants({ variant: "secondary", className: "max-w-full gap-1 align-middle font-medium" })

function ImageAvatar({ src, generated = false }: { src: string; generated?: boolean }) {
  return <span aria-hidden className="relative inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground ring-1 ring-background">
    <ImageIcon size={14} />
    {/* Native lazy loading avoids per-cell preloaders and server-side optimization of user URLs. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={canonicalPublicStorageUrl(src)} alt="" width={24} height={24} loading="lazy" decoding="async" referrerPolicy={generated ? "same-origin" : "no-referrer"}
      className="absolute inset-0 size-full rounded-full object-cover" onError={event => { event.currentTarget.hidden = true }} />
  </span>
}

export const RecordRowGeneratedAvatar = memo(function RecordRowGeneratedAvatar({ fields, data, siteId }: {
  fields: ValidatedTemplateField[]; data: Record<string, unknown>; siteId: string
}) {
  for (const field of fields) {
    const src = recordGeneratedCover(field, data?.[field.name], siteId)
    if (src) return <ImageAvatar key={src} src={src} generated />
  }
  return null
})

export const RecordTableCellValue = memo(function RecordTableCellValue({ type, text, field }: { type: string; text: string; field?: ValidatedTemplateField }) {
  if (type === "select") return <RecordSelectChip field={field} value={text} />
  if (type === "file" || type === "text") {
    const file = tableFilePreview(text)
    if (!file) return shortCellText(text)
    if (file.kind === "image") return <span className="flex min-w-0 items-center gap-2">
      <ImageAvatar key={file.src} src={file.src} /><span className="truncate">{file.name}</span>
    </span>
    if (type === "text") return shortCellText(text)
    const Icon = fileIcons[file.kind]
    return <span className={chipClass}><Icon size={14} /><span className="truncate">{file.name}</span></span>
  }
  const { images, extra, label } = tableTextPreview(text)
  if (!images.length) return label
  return <span className="flex min-w-0 items-center gap-2">
    <span className="inline-flex shrink-0 items-center -space-x-1.5">{images.map(src => <ImageAvatar key={src} src={src} />)}
      {extra && <span aria-label="More images" title="More images" className="z-10 inline-flex size-5 items-center justify-center rounded-full bg-secondary text-xs ring-1 ring-background">+</span>}
    </span>
    <span className="truncate">{label}</span>
  </span>
})