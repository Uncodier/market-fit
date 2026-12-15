import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { AssetTypeArtwork } from "@/app/components/canvas/editor/ShelfTiles"
import { LoadingSkeleton } from "@/app/components/ui/loading-skeleton"
import { catalogAssetKind } from "@/lib/canvas/asset-label"
import { assetBrowserUrl, assetDisplayLabel, type AssetWithThumbnail } from "./asset-utils"

function TextPreview({ src, onError }: { src: string; onError: (failed: boolean) => void }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const response = await fetch(src)
        if (!response.ok) throw new Error("Text preview unavailable")
        const content = await response.text()
        if (active) setText(content)
      } catch { if (active) onError(true) }
    })()
    return () => { active = false }
  }, [src, onError])

  if (text === null) return <div className="flex h-full flex-col items-center justify-center gap-2">
    <LoadingSkeleton variant="fullscreen" size="md" />
    <p className="text-sm text-muted-foreground">Loading content...</p>
  </div>
  return <div className="h-full overflow-auto bg-white p-4 text-gray-800">
    <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed">{text}</pre>
  </div>
}

type PreviewProps = { asset: AssetWithThumbnail; compact?: boolean }

function Preview({ asset, compact }: PreviewProps) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const [sourceFailed, setSourceFailed] = useState(false)
  const [useGoogleViewer, setUseGoogleViewer] = useState(false)
  const paused = useRef(false)
  const src = assetBrowserUrl(asset.file_path)
  const thumbnail = assetBrowserUrl(asset.thumbnailUrl)
  const kind = catalogAssetKind(asset.file_type)
  const label = assetDisplayLabel(asset)
  const mime = asset.file_type.toLowerCase().split(";", 1)[0].trim()
  const artwork = <AssetTypeArtwork kind={kind} mime={mime} />
  const pdf = mime === "application/pdf" || /\.pdf$/i.test(label)
  const text = /^(?:text\/(?:plain|markdown|csv|yaml|xml)|application\/(?:json|xml|x-yaml))$/.test(mime)
    || /\.(?:txt|md|json|xml|csv|log|conf|config|yml|yaml|ini|env)$/i.test(label) || /readme|faq|changelog|license|config/i.test(label)
  const documentPreview = !compact && kind === "file" && (pdf || text)

  // A private object key must never become an image/video request or viewer URL.
  // Only use a metadata poster for public rows, or for videos that already used it.
  const showThumbnail = thumbnail && !thumbnailFailed && (asset.is_public || (kind === "video" && src))
  const mediaClass = "h-full w-full object-cover"
  if (showThumbnail && !(documentPreview && src && !sourceFailed)) return <Image unoptimized src={thumbnail} alt={label} width={320} height={320}
    className={mediaClass} onError={() => setThumbnailFailed(true)} />
  if (!src || sourceFailed) return artwork
  if (kind === "image" || kind === "svg") return <Image unoptimized src={src} alt={label} width={320} height={320}
    className={mediaClass} onError={() => setSourceFailed(true)} />
  if (kind === "video") return <video src={src.includes("#") ? src : `${src}#t=0.001`} className={mediaClass}
    aria-label={label} muted playsInline preload="metadata" autoPlay={!compact} onError={() => setSourceFailed(true)}
    onTimeUpdate={event => {
      const video = event.currentTarget
      if (!paused.current && video.currentTime > 0.1) {
        paused.current = true
        video.pause()
        video.currentTime = 0.001
      }
    }} />
  if (!documentPreview) return artwork

  if (pdf) {
    // Preserve the existing public PDF viewer fallback, but never send a private URL to it.
    const viewer = useGoogleViewer ? `https://docs.google.com/gview?url=${encodeURIComponent(src)}&embedded=true`
      : `${src.split("#")[0]}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`
    return <iframe key={viewer} title={label} src={viewer}
      className="h-full w-full border-0 bg-white" onErrorCapture={() => {
        if (asset.is_public && !useGoogleViewer) setUseGoogleViewer(true)
        else setSourceFailed(true)
      }} />
  }
  return <TextPreview src={src} onError={setSourceFailed} />
}

export function AssetPreview({ asset, compact = false }: PreviewProps) {
  return <div className={compact ? "relative h-9 w-9 shrink-0 overflow-hidden rounded-md bg-muted" : "relative h-full w-full"}>
    <Preview key={JSON.stringify([asset.id, asset.file_path, asset.thumbnailUrl, asset.file_type, asset.is_public])} asset={asset} compact={compact} />
  </div>
}