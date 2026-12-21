import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { Download, Loader } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { RecordSelection } from "../lib/export-selection"

export function RecordsExportDialog({ disabled, ...selection }: RecordSelection & { disabled: boolean }) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<"csv" | "pdf" | null>(null)
  const label = t("export") || "Export"

  async function download(format: "csv" | "pdf") {
    if (busy || disabled) return
    setBusy(format)
    try {
      const { exportSelection } = await import("../lib/export-selection")
      await exportSelection(selection, format)
      setOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export the selected records.")
    } finally {
      setBusy(null)
    }
  }

  return <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
    <DialogTrigger asChild>
      <Button type="button" variant="secondary" size="sm" className="h-9 gap-2 rounded-full px-4"
        disabled={disabled || !selection.siteId || !selection.selectedRecords.size} aria-label={label}>
        <Download className="h-4 w-4" /><span>{label}</span>
      </Button>
    </DialogTrigger>
    <DialogContent busy={!!busy} className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>{selection.selectedRecords.size} {t("records.bulk.selected") || "selected"}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="grid grid-cols-2 gap-3">
          {(["csv", "pdf"] as const).map(format => (
            <Button key={format} type="button" variant="outline" disabled={disabled || !!busy} onClick={() => download(format)}>
              {busy === format ? <Loader className="animate-spin" /> : <Download />}{format.toUpperCase()}
            </Button>
          ))}
        </div>
      </DialogBody>
    </DialogContent>
  </Dialog>
}