import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { safePublicPreviewUrl } from '@/lib/canvas/public-preview-url'
import { AssetTypeArtwork } from './ShelfTiles'
import { readPrivatePoster, type CatalogAsset } from './asset-catalog'

type Props = { asset: CatalogAsset; actor: string; site: string }

/** A poster is shelf-only. Nothing here is passed to the frame or written into a layer. */
export function LibraryPoster({ asset, actor, site }: Props) {
  const { preview } = asset
  const target = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false), [blob, setBlob] = useState<string>(), [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!preview || !target.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '48px' })
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [preview])
  useEffect(() => {
    if ((!visible && typeof IntersectionObserver !== 'undefined') || preview?.type !== 'private') return
    const abort = new AbortController()
    let url: string | undefined
    void readPrivatePoster(asset.id, actor, site, abort.signal).then(poster => {
      if (!abort.signal.aborted) { url = URL.createObjectURL(poster); setBlob(url) }
    }).catch(() => { if (!abort.signal.aborted) setFailed(true) })
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url) }
  }, [asset.id, actor, site, visible, preview?.type])

  const source = preview?.type === 'private' ? blob : preview && safePublicPreviewUrl(preview.url, preview.type)
  return <span ref={target} className="absolute inset-0">
    <AssetTypeArtwork kind={asset.kind} mime={asset.mime}/>
    {(visible || typeof IntersectionObserver === 'undefined') && source && !failed && (preview?.type === 'video'
      ? <video src={`${source}#t=0.001`} muted playsInline preload="metadata" crossOrigin="anonymous" disablePictureInPicture tabIndex={-1} draggable={false} onError={() => setFailed(true)}/>
      : <Image unoptimized width={320} height={180} alt="" src={source} draggable={false} crossOrigin={preview?.type==='image'?'anonymous':undefined} referrerPolicy="no-referrer" onError={() => setFailed(true)}/>)}
  </span>
}