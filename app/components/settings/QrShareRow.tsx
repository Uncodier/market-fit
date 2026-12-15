import { useId } from "react"
import QRCode from "react-qr-code"
import { toast } from "sonner"
import { Button } from "../ui/button"
import { Copy, Download, ExternalLink } from "../ui/icons"
import { downloadSettingsQr } from "./share-qr"

type Labels = {
  qrTitle: string; qrHeading: string; scanHint: string; download: string
  linkHeading: string; description: string; copy: string; open: string
  copied: string; copyFailed: string
}

export function QrShareRow({ url, filename, labels, printable = false }: {
  url: string; filename: string; labels: Labels; printable?: boolean
}) {
  const id = useId()
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success(labels.copied)
    } catch {
      toast.error(labels.copyFailed)
    }
  }
  return <div className="flex min-w-0 flex-col md:flex-row gap-6 items-center">
    <div className="flex items-center gap-4 w-full md:w-auto shrink-0 justify-center">
      <div id={id} className="shrink-0 bg-white p-1.5 rounded-lg border shadow-sm">
        <QRCode value={url} size={72} level="M" title={labels.qrTitle} />
      </div>
      <div className="flex flex-col items-start gap-2">
        <div className="space-y-0.5">
          <h4 className="font-semibold text-sm">{labels.qrHeading}</h4>
          <p className="text-xs text-muted-foreground">{labels.scanHint}</p>
        </div>
        <Button variant="secondary" size="sm" type="button" onClick={() => printable ? downloadSettingsQr(id, filename, 'print') : downloadSettingsQr(id, filename)} className="h-7 text-xs px-3">
          <Download className="h-3 w-3 mr-1.5" />{labels.download}
        </Button>
      </div>
    </div>
    <div className="hidden md:block w-px h-16 bg-border shrink-0" />
    <div className="flex-1 min-w-0 space-y-2 w-full">
      <h4 className="text-sm font-semibold">{labels.linkHeading}</h4>
      <p className="text-xs text-muted-foreground">{labels.description}</p>
      <div className="flex items-center gap-2 mt-2 bg-muted/50 border rounded-lg p-1.5 pl-3">
        <span className="flex-1 min-w-0 text-sm font-mono text-muted-foreground truncate select-all">{url}</span>
        <div className="flex items-center gap-1 shrink-0">
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" onClick={copy} title={labels.copy} aria-label={labels.copy}>
            <Copy className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" asChild>
            <a href={url} target="_blank" rel="noopener noreferrer" title={labels.open} aria-label={labels.open}><ExternalLink className="h-4 w-4" /></a>
          </Button>
        </div>
      </div>
    </div>
  </div>
}