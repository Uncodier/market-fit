import Image from "next/image"
import { useEffect, useRef, useState } from "react"
import { Input } from "@/app/components/ui/input"
import { useLocalization } from "@/app/context/LocalizationContext"
import { coverTypes, loadCoverImages, type CoverImage } from "../lib/cover-assets"

type Props = {
  site: string
  value?: CoverImage | File | null
  disabled: boolean
  position: number
  onPosition: (position: number) => void
  onChoose: (image: CoverImage | File) => void
}

export function CoverLibrary({ site, value, disabled, position, onPosition, onChoose }: Props) {
  const { t } = useLocalization()
  const [images, setImages] = useState<CoverImage[] | null>()
  const [invalid, setInvalid] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const request = useRef(0)
  useEffect(() => {
    let active = true
    loadCoverImages(site).then(rows => { if (active) setImages(rows) }).catch(() => { if (active) setImages(null) })
    return () => { active = false; request.current = 0 }
  }, [site])
  useEffect(() => {
    if (!value || !preview.current) return
    const src = "id" in value ? value.file_path : URL.createObjectURL(value)
    preview.current.style.backgroundImage = `url("${src}")`
    return () => { if (!("id" in value)) URL.revokeObjectURL(src) }
  }, [value])

  return <fieldset disabled={disabled} className="space-y-3 text-sm">
    {value && <>
      <div ref={preview} role="img" aria-label={value.name} className="aspect-[4/1] rounded-lg bg-muted bg-cover"
        style={{ backgroundPosition: `50% ${position}%` }} />
      <label className="flex items-center gap-3">{t("records.header.position")}
        <input type="range" min={0} max={100} value={position} className="min-w-0 flex-1 accent-foreground"
          onChange={event => onPosition(event.target.valueAsNumber)} />
      </label>
    </>}
    <label className="block space-y-1 font-medium">{t("records.header.upload")}
      <Input type="file" accept={coverTypes.join(",")} onChange={async event => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (!file) return
        const token = ++request.current
        if (!coverTypes.includes(file.type) || !file.size || file.size > 8 * 1024 ** 2) return setInvalid(true)
        try {
          const bitmap = await createImageBitmap(file)
          bitmap.close()
          if (token !== request.current) return
          setInvalid(false); onChoose(file)
        } catch { if (token === request.current) setInvalid(true) }
      }} />
    </label>
    <p className="text-xs text-muted-foreground">{t("records.header.uploadHint")}</p>
    {invalid && <p role="alert" className="text-destructive">{t("records.header.imageFailed")}</p>}
    {images === undefined ? <p role="status">{t("common.loading")}</p>
      : !images ? <p role="alert">{t("records.header.imageFailed")}</p>
      : !images.length ? <p className="text-muted-foreground">{t("records.header.noImages")}</p>
      : <div className="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto p-1">
        {images.map(image => <button key={image.id} type="button" title={image.name}
          aria-pressed={!!value && "id" in value && image.id === value.id}
          className="relative aspect-video overflow-hidden rounded-md bg-muted hover:opacity-90 aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2"
          onClick={() => { request.current++; setInvalid(false); onChoose(image) }}>
          <Image fill unoptimized src={image.file_path} alt={image.name} className="object-cover" />
        </button>)}
      </div>}
  </fieldset>
}