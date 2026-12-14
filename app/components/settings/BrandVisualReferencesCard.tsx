"use client"

import { useId, useRef, useState } from "react"
import Image from "next/image"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { isDemoSiteId } from "@/lib/demo-utils"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { PlusCircle, UploadCloud } from "../ui/icons"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader, snapshotsDiffer } from "../ui/section-card"
import {
  MAX_BRAND_ARTWORK, MAX_BRAND_FILE_BYTES, brandReferenceUrl, uploadBrandReference, type BrandVisualReferences,
} from "./brand-visual-references"

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"]
const ICON_TYPES = ["image/x-icon", "image/vnd.microsoft.icon"]
const FILE_RULES_ID = "brand-visual-references-file-rules"

type Kind = "logo" | "icon" | "artwork"

interface Props {
  siteId: string
  value: BrandVisualReferences | undefined
  onSave: (references: BrandVisualReferences) => Promise<void>
}

function fileError(file: File, kind: Kind) {
  if (file.size > MAX_BRAND_FILE_BYTES) return "Choose a file that is 4 MiB or smaller."
  if (IMAGE_TYPES.includes(file.type) || (!file.type && /\.(png|jpe?g|webp)$/i.test(file.name))) return
  if (kind === "icon" && (ICON_TYPES.includes(file.type) ||
    ((!file.type || file.type === "application/octet-stream") && /\.ico$/i.test(file.name)))) return
  return kind === "icon" ? "Choose a PNG, JPEG, WebP, or .ico file." : "Choose a PNG, JPEG, or WebP file."
}

interface ReferenceSlotProps {
  name: string
  kind: Kind
  siteId: string
  filename?: string
  disabled: boolean
  demo: boolean
  onFile: (file: File) => void
  onError: (message: string) => void
  onRemove: () => void
}

function ReferenceSlot({ name, kind, siteId, filename, disabled, demo, onFile, onError, onRemove }: ReferenceSlotProps) {
  const id = useId()
  const [dragging, setDragging] = useState(false)
  const locked = disabled || demo
  const label = `${filename ? "Replace" : "Add"} ${name}`
  const url = filename ? brandReferenceUrl(siteId, filename) : undefined
  const preview = url ? (
    <Image unoptimized src={url} width={160} height={80} alt={`${name} preview`} className="h-20 w-full rounded-md bg-muted object-contain" />
  ) : filename ? <span className="text-sm text-muted-foreground">Preview unavailable.</span> : null
  const inputProps = {
    id, type: "file", disabled: locked, "aria-label": label, "aria-describedby": FILE_RULES_ID,
    accept: [...IMAGE_TYPES, ...(kind === "icon" ? [...ICON_TYPES, ".ico"] : [])].join(","),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = "" // Allow retrying the same file after a failed upload.
      if (!locked && file) onFile(file)
    },
  }
  return (
    <div className={cn("min-w-0 space-y-2", kind === "artwork" && "rounded-lg border p-3")}>
      {kind === "artwork" ? (
        <>
          {preview}
          <Label htmlFor={id}>{label}</Label>
          <Input {...inputProps} />
        </>
      ) : (
        <label htmlFor={id} className={cn(
          "relative flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center focus-within:ring-2 focus-within:ring-ring",
          locked ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted/50",
          dragging && !locked && "border-primary bg-muted",
        )}
          onDragOver={event => {
            event.preventDefault()
            event.dataTransfer.dropEffect = locked ? "none" : "copy"
            setDragging(!locked && event.dataTransfer.types.includes("Files"))
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault()
            event.stopPropagation()
            setDragging(false)
            if (locked) return
            const files = event.dataTransfer.files
            if (files.length > 1) onError(`Drop one ${name} file at a time.`)
            else if (files.length === 1) onFile(files[0])
          }}
        >
          {preview ?? <UploadCloud aria-hidden="true" className="h-7 w-7 text-muted-foreground" />}
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-muted-foreground">{dragging && !locked ? "Drop to upload" : "Drag and drop or click to browse"}</span>
          <input {...inputProps} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:pointer-events-none" />
        </label>
      )}
      {filename && (
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onRemove}>
          Remove {name}
        </Button>
      )}
    </div>
  )
}

// The parent keys this card by scope. Each mount owns its draft and pending operations.
export function BrandVisualReferencesCard({ siteId, value, onSave }: Props) {
  const [draft, setDraft] = useState(() => ({
    logo: value?.logo, icon: value?.icon, artwork: value?.artwork?.slice(0, MAX_BRAND_ARTWORK) ?? [],
  }))
  const [saved, setSaved] = useState(draft)
  const [phase, setPhase] = useState<"idle" | "uploading" | "saving" | "saved">("idle")
  const [error, setError] = useState("")
  const inFlight = useRef(false)
  const artworkPicker = useRef<HTMLInputElement>(null)
  const demo = isDemoSiteId(siteId)
  const permissions = useOptionalPermissions()
  const canEdit = !permissions || (permissions.siteId === siteId && !permissions.capabilitiesPending && permissions.can("update"))
  const busy = phase === "uploading" || phase === "saving"
  const dirty = snapshotsDiffer(saved, draft)
  const addArtworkDisabled = busy || !canEdit || demo || draft.artwork.length >= MAX_BRAND_ARTWORK

  function update(kind: Kind, index: number, filename?: string) {
    setDraft(current => {
      if (kind !== "artwork") return { ...current, [kind]: filename }
      const artwork = [...current.artwork]
      artwork.splice(index, 1, ...(filename ? [filename] : []))
      return { ...current, artwork }
    })
  }

  async function upload(kind: Kind, index: number, file: File) {
    if (demo || !canEdit || inFlight.current || (kind === "artwork" && index >= MAX_BRAND_ARTWORK)) return
    const invalid = fileError(file, kind)
    if (invalid) {
      setError(invalid)
      setPhase("idle")
      return
    }
    inFlight.current = true
    setPhase("uploading")
    setError("")
    try {
      const filename = await uploadBrandReference(siteId, file, kind)
      update(kind, index, filename)
    } catch (cause) {
      const reason = cause instanceof Error && cause.message ? cause.message : "Check the file and try again."
      setError(`Could not upload ${kind}. ${reason}`)
    } finally {
      inFlight.current = false
      setPhase("idle")
    }
  }

  function remove(kind: Kind, index: number) {
    if (!canEdit || inFlight.current) return
    update(kind, index)
    setError("")
    setPhase("idle")
  }

  async function save() {
    if (!canEdit || inFlight.current || !dirty) return
    inFlight.current = true
    setPhase("saving")
    setError("")
    try {
      await onSave({
        ...(draft.logo && { logo: draft.logo }),
        ...(draft.icon && { icon: draft.icon }),
        ...(draft.artwork.length > 0 && { artwork: [...draft.artwork] }),
      })
      setSaved(draft)
      setPhase("saved")
    } catch {
      setError("Could not save visual references. Your changes are still here. Try again.")
      setPhase("idle")
    } finally {
      inFlight.current = false
    }
  }

  function slot(kind: Kind, index: number, filename?: string) {
    return (
      <ReferenceSlot
        key={`${kind}-${index}`} name={kind === "artwork" && filename ? `artwork ${index + 1}` : kind}
        kind={kind} siteId={siteId} filename={filename} disabled={busy || !canEdit} demo={demo}
        onFile={file => void upload(kind, index, file)} onError={setError} onRemove={() => remove(kind, index)}
      />
    )
  }

  return (
    <SectionCard id="brand-visual-references">
      <SectionCardHeader
        title="Brand visual references"
        description="Files upload as soon as you choose them and are public to anyone with the link. Save your selection to share these references with your agent."
      />
      <SectionCardContent>
        <p id={FILE_RULES_ID} className="text-sm text-muted-foreground">
          Choose PNG, JPEG, or WebP files, up to 4 MiB per file. Icons can also use .ico files.
        </p>
        {demo && <p className="text-sm">Uploads are disabled on demo sites.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {slot("logo", 0, draft.logo)}
          {slot("icon", 0, draft.icon)}
        </div>
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
          <h4 className="text-sm font-medium">Artwork ({draft.artwork.length} of {MAX_BRAND_ARTWORK})</h4>
          <Button type="button" variant="outline" size="sm" className="shrink-0" data-permission="allow"
            aria-label="Add artwork" aria-describedby={`brand-artwork-description ${FILE_RULES_ID}`} disabled={addArtworkDisabled} onClick={() => artworkPicker.current?.click()}>
            <PlusCircle aria-hidden="true" className="mr-2 h-4 w-4" /> Add
          </Button>
          <p id="brand-artwork-description" className="col-span-2 text-sm text-muted-foreground">
            Add photos, illustrations, or designs that show your agent your brand’s visual style.
          </p>
          <input ref={artworkPicker} type="file" hidden aria-label="Artwork file" accept={IMAGE_TYPES.join(",")} disabled={addArtworkDisabled}
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""
              if (file && !addArtworkDisabled) void upload("artwork", draft.artwork.length, file)
            }} />
        </div>
        {draft.artwork.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
          {draft.artwork.map((file, index) => slot("artwork", index, file))}
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </SectionCardContent>
      <SectionCardFooter onSave={save} saving={phase === "saving"} saveDisabled={!canEdit || busy || !dirty} saveLabel="Save visual references">
        <p role="status" className="mr-auto text-sm text-muted-foreground">
          {phase === "uploading" ? "Uploading file…" : phase === "saving" ? "Saving visual references…" :
            phase === "saved" ? "Visual references saved." : dirty ? "Unsaved changes" : ""}
        </p>
      </SectionCardFooter>
    </SectionCard>
  )
}