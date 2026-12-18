import { useState } from "react"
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

export function CategoryCoverBanner({ preset }: { preset: RecordCategoryCoverPreset }) {
  const { t } = useLocalization()
  if (!RECORD_CATEGORY_COVER_PRESETS.includes(preset)) return null
  return <div role="img" aria-label={t("records.header.cover", { preset: t(`records.header.${preset}`) })}
    className={`mb-4 h-24 w-full rounded-lg md:h-32 ${colors[preset]}`} />
}

type Props = {
  preset: RecordCategoryCoverPreset | null
  className: string
  busy: boolean
  error: string | null
  clearError: () => void
  onSave: (value: RecordCategoryCoverPreset | null) => Promise<boolean>
}

export function CategoryCoverPicker({ preset, className, busy, error, clearError, onSave }: Props) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(preset)
  const label = t(preset ? "records.header.changeCover" : "records.header.addCover")

  function changeOpen(next: boolean) {
    if (busy) return
    clearError()
    setSelected(preset)
    setOpen(next)
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" className={className} disabled={busy}>
      <CoverIcon size={15} />{label}
    </Button></DialogTrigger>
    <DialogContent size="sm" busy={busy} aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
      <DialogBody className="space-y-3">
        <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
          <legend className="sr-only">{label}</legend>
          {RECORD_CATEGORY_COVER_PRESETS.map(key => <label key={key} className="cursor-pointer rounded-md border p-2 text-sm has-[:checked]:border-foreground">
            <span aria-hidden="true" className={`mb-2 block h-9 rounded ${colors[key]}`} />
            <input type="radio" name="category-cover" className="mr-2" value={key} checked={selected === key}
              onChange={() => { setSelected(key); clearError() }} />{t(`records.header.${key}`)}
          </label>)}
          {preset && <label className="col-span-2 cursor-pointer p-1 text-sm">
            <input type="radio" name="category-cover" className="mr-2" checked={selected === null}
              onChange={() => { setSelected(null); clearError() }} />{t("records.header.noCover")}
          </label>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter><Button type="button" data-permission="update" disabled={busy || selected === preset}
        onClick={async () => { if (await onSave(selected)) setOpen(false) }}>
        {t(busy ? "common.saving" : selected === null && preset ? "records.header.removeCover" : "records.header.saveCover")}
      </Button></DialogFooter>
    </DialogContent>
  </Dialog>
}