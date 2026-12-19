import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { CoverLibrary } from "./CoverLibrary"
import { uploadCover, type CoverImage } from "../lib/cover-assets"
import type { CategoryAppearance } from "../lib/category-presentation"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { Image as CoverIcon } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { RECORD_CATEGORY_COVER_PRESETS, type RecordCategoryCoverPreset } from "../lib/category-presentation"

const colors: Record<RecordCategoryCoverPreset, string> = {
  slate: "bg-slate-300 dark:bg-slate-600",
  sage: "bg-[#b7c9af] dark:bg-[#64765e]",
  sand: "bg-[#e6d3b7] dark:bg-[#917b5e]",
  mist: "bg-gradient-to-br from-slate-200 via-sky-200 to-teal-200 dark:from-slate-700 dark:via-sky-800 dark:to-teal-800",
  dusk: "bg-gradient-to-br from-indigo-300 via-violet-300 to-rose-200 dark:from-indigo-900 dark:via-violet-800 dark:to-rose-800",
  dawn: "bg-gradient-to-br from-rose-200 via-orange-200 to-amber-100 dark:from-rose-900 dark:via-orange-800 dark:to-amber-700",
}

type Cover = { preset?: RecordCategoryCoverPreset | null; image?: CoverImage; position?: number }

export function CategoryCoverBanner({ preset, image, position = 50 }: Cover) {
  const { t } = useLocalization()
  const color = preset && RECORD_CATEGORY_COVER_PRESETS.includes(preset) ? colors[preset] : "bg-muted"
  const name = preset ? t(`records.header.${preset}`) : image?.name
  return <div role={name ? "img" : undefined} aria-label={name ? t("records.header.cover", { preset: name }) : undefined}
    className={`relative left-1/2 mb-4 h-[clamp(9rem,24cqw,19rem)] w-[100cqw] -translate-x-1/2 overflow-hidden ${color}`}>
    {image && <Image key={image.id} fill unoptimized loading="eager" alt="" src={image.file_path} className="object-cover"
      style={{ objectPosition: `50% ${position}%` }} onError={event => { event.currentTarget.hidden = true }} />}
  </div>
}

type Props = Cover & {
  site: string
  assetId?: string | null
  preset: RecordCategoryCoverPreset | null
  className: string
  busy: boolean
  error: string | null
  clearError: () => void
  onSave: (value: CategoryAppearance) => Promise<boolean>
}

export function CategoryCoverPicker({ preset, site, assetId, image, position = 50, className, busy, error, clearError, onSave }: Props) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(preset)
  const [choice, setChoice] = useState<CoverImage | File | null>()
  const [offset, setOffset] = useState(position)
  const [uploading, setUploading] = useState(false)
  const [failed, setFailed] = useState(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const locked = busy || uploading
  const hasCover = !!(preset || assetId)
  const label = t(hasCover ? "records.header.changeCover" : "records.header.addCover")
  const preview = choice === undefined ? image : choice
  const chosenId = choice === undefined ? assetId ?? null : choice && "id" in choice ? choice.id : null
  const removing = !selected && !chosenId && !preview
  const unchanged = selected === preset && chosenId === (assetId ?? null) && (!chosenId || offset === position) && !(preview && "size" in preview)

  function choose(color: RecordCategoryCoverPreset | null, picture: CoverImage | File | null = null) {
    setSelected(color); setChoice(picture); setOffset(50); setFailed(false); clearError()
  }

  async function save() {
    if (locked || unchanged) return
    let id = chosenId
    if (choice && "size" in choice) {
      setUploading(true); setFailed(false)
      try {
        const uploaded = await uploadCover(site, choice)
        if (!mounted.current) return
        setChoice(uploaded)
        id = uploaded.id
      } catch { setFailed(true); return } finally { setUploading(false) }
    }
    const update = assetId !== undefined ? { cover_asset_id: id ?? null, cover_position: id ? offset : 50 } : {}
    if (await onSave({ cover_preset: selected, ...update })) setOpen(false)
  }

  function changeOpen(next: boolean) {
    if (locked) return
    clearError()
    setChoice(undefined); setOffset(position); setFailed(false)
    setSelected(preset)
    setOpen(next)
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" className={className} disabled={busy}>
      <CoverIcon size={15} />{label}
    </Button></DialogTrigger>
    <DialogContent size="md" busy={locked} aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
      <DialogBody className="space-y-3">
        <Tabs defaultValue={assetId ? "images" : "colors"}>
        {assetId !== undefined && <TabsList>
          <TabsTrigger value="colors">{t("records.header.colors")}</TabsTrigger>
          <TabsTrigger value="images">{t("records.header.images")}</TabsTrigger>
        </TabsList>}
        <TabsContent value="colors">
        <fieldset disabled={locked} className="grid grid-cols-2 gap-2">
          <legend className="sr-only">{label}</legend>
          {RECORD_CATEGORY_COVER_PRESETS.map(key => <label key={key} className="cursor-pointer rounded-md border p-2 text-sm has-[:checked]:border-foreground">
            <span aria-hidden="true" className={`mb-2 block h-9 rounded ${colors[key]}`} />
            <input type="radio" name="category-cover" className="mr-2" value={key} checked={selected === key}
              onChange={() => choose(key)} />{t(`records.header.${key}`)}
          </label>)}
        </fieldset>
        </TabsContent>
        {assetId !== undefined && <TabsContent value="images">
          <CoverLibrary site={site} value={preview} disabled={locked} position={offset} onPosition={setOffset}
            onChoose={picture => choose(null, picture)} />
        </TabsContent>}
        </Tabs>
        {hasCover && <label className="block cursor-pointer p-1 text-sm">
          <input type="radio" name="category-cover" className="mr-2" disabled={locked} checked={removing}
            onChange={() => choose(null)} />{t("records.header.noCover")}
        </label>}
        {failed && <p role="alert" className="text-sm text-destructive">{t("records.header.imageFailed")}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter><Button type="button" data-permission="update" disabled={locked || unchanged} onClick={save}>
        {t(locked ? "common.saving" : removing && hasCover ? "records.header.removeCover" : "records.header.saveCover")}
      </Button></DialogFooter>
    </DialogContent>
  </Dialog>
}