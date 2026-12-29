import { useEffect, useRef } from 'react'
import { File } from '@/app/components/ui/icons'
import type { AttachmentUpload } from '../hooks/useAttachmentUpload'

export function AttachmentUploadTile({ upload }: { upload: AttachmentUpload }) {
  const { file, percent, queued } = upload
  const tile = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = tile.current?.parentElement
    if (strip && !queued) strip.scrollLeft = 0
  }, [queued])
  const isImage = file.type.startsWith('image/')
  useEffect(() => {
    const element = tile.current
    if (!element || !isImage || !URL.createObjectURL) return
    const url = URL.createObjectURL(file)
    element.style.backgroundImage = `url("${url}")`
    return () => {
      element.style.backgroundImage = ''
      URL.revokeObjectURL(url)
    }
  }, [file, isImage])

  const spinning = !queued && (percent === null || percent === 100)
  const status = queued ? 'Queued' : percent === 100 ? 'Saving…' : percent === null ? 'Uploading…' : `${percent}%`
  return <div ref={tile} className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted bg-cover bg-center"
    title={`${file.name} — ${status}`} role="progressbar" aria-label={`Upload progress for ${file.name}`}
    aria-valuenow={spinning || queued ? undefined : percent ?? undefined} aria-valuetext={status}>
    {!isImage && <File className="h-7 w-7 text-muted-foreground" />}
    <div className="absolute inset-0 grid place-items-center bg-black/60 text-white" aria-hidden="true">
      <svg viewBox="0 0 40 40" className={`col-start-1 row-start-1 h-10 w-10 ${spinning ? 'motion-safe:animate-spin' : '-rotate-90'}`}
        fill="none" stroke="currentColor" strokeWidth="3">
        <circle cx="20" cy="20" r="17" opacity="0.3" />
        <circle cx="20" cy="20" r="17" pathLength="100" strokeDasharray="100" strokeDashoffset={spinning ? 70 : 100 - (percent ?? 0)} />
      </svg>
      <span className="col-start-1 row-start-1 text-[10px] font-medium tabular-nums">{spinning || queued ? '…' : status}</span>
    </div>
  </div>
}