import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { filmstripSamples, filmstripTileCount, filmstripTileWidth, type FilmstripSample } from '@/lib/canvas/filmstrip'
import { canvasLayerThumbnail } from '@/lib/canvas/layer-thumbnail'
import type { CanvasDocument, CanvasLayer } from '@/lib/canvas/model-types'
import { filmstripTileHeight, paintMediaFilmstrip } from './media-filmstrip'
import styles from './canvas-timeline.module.css'

function swatch(value: string | undefined, fallback: string) {
  return value && /^#(?:[\da-f]{3,4}|[\da-f]{6}(?:[\da-f]{2})?)$/i.test(value) ? value : fallback
}
const labels = { audio: 'Audio', video: 'Video', image: 'Image', svg: 'SVG', html: 'HTML', file: 'File' }
function LayerSwatch({ layer }: { layer: CanvasLayer }) {
  const id = useId().replace(/[^\w-]/g, '')
  const { kind, style } = layer, ring = !!style['border-color']
  const w = Math.min(100, 44 * layer.w / Math.max(1, layer.h)), h = Math.min(44, 100 * layer.h / Math.max(1, layer.w))
  const tile = <>
    <rect width="120" height="64" fill={kind === 'text' ? '#33293e' : kind === 'audio' ? '#213c35' : '#222831'}/>
    {kind === 'box' ? <rect x={(120-w)/2} y={(64-h)/2} width={w} height={h} rx={style['border-radius'] === '50%' ? Math.min(w,h)/2 : 2}
      fill={swatch(style.background ?? style['background-color'], ring ? 'none' : '#79a4cd')} stroke={ring ? swatch(style['border-color'], '#abb4c4') : 'none'} strokeWidth={3}/>
      : <text x="60" y="36" textAnchor="middle" fill={swatch(style.color, '#f5eefb')} fontSize={kind === 'text' ? 12 : 14} fontWeight="600">{kind === 'text' ? (layer.text || layer.name).slice(0,18) : labels[kind]}</text>}
  </>
  return <svg aria-hidden="true" width="100%" height="100%"><defs><pattern id={id} width="68" height="36" patternUnits="userSpaceOnUse" viewBox="0 0 120 64">{tile}</pattern></defs><rect width="100%" height="100%" fill={`url(#${id})`}/></svg>
}

function useStripLayout(ref: RefObject<HTMLSpanElement | null>, enabled: boolean, frozen: boolean) {
  const [size,setSize] = useState({width:0,height:0}), [visible,setVisible] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(()=>{
    const node=ref.current
    if (!node || !enabled || frozen) return
    const measure=()=>{
      const width=node.clientWidth,height=node.clientHeight
      setSize(old=>old.width===width&&old.height===height ? old : {width,height})
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer=new ResizeObserver(measure);observer.observe(node)
    return ()=>observer.disconnect()
  },[ref,enabled,frozen])
  useEffect(()=>{
    const node=ref.current
    if (!node || !enabled || typeof IntersectionObserver === 'undefined') return
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting))
    observer.observe(node)
    return ()=>observer.disconnect()
  },[ref,enabled])
  return {...size,visible}
}

function MediaFilmstrip({ kind, fit, url, samples, visible, tileWidth }: { kind: CanvasLayer['kind']; fit?: string; url: string; samples: readonly FilmstripSample[]; visible: boolean; tileWidth: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), complete = useRef(false), [ready,setReady] = useState(false)
  useEffect(()=>{
    if (!canvas.current || !visible || complete.current) return
    const abort = new AbortController()
    void paintMediaFilmstrip(canvas.current,kind,fit,url,samples,abort.signal,()=>setReady(true))
      .then(()=>{if (!abort.signal.aborted) complete.current = true})
    return ()=>abort.abort()
  },[kind,fit,url,samples,visible])
  return <canvas className={styles.thumbnail} ref={canvas} width={samples.length*tileWidth} height={filmstripTileHeight} data-ready={ready}/>
}

export function LayerArtwork({ doc, layer, media, frozen }: { doc: CanvasDocument; layer: CanvasLayer; media?: string; frozen: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const authored = ['text','box','svg','html'].includes(layer.kind)
  const {width,height,visible} = useStripLayout(ref,!!media || authored,frozen)
  const count = filmstripTileCount(width)
  // Avoid replicating a very large authored subtree 16 times in a single frame.
  const sourceBudget = Math.max(1,Math.floor(524288/Math.max(1,layer.range.end-layer.range.start)))
  const samples = useMemo(()=>filmstripSamples(layer,media ? count : Math.min(count,sourceBudget)),[layer,count,media,sourceBudget])
  const srcDoc = useMemo(()=>canvasLayerThumbnail(doc,layer,samples,{width,height}),[doc,layer,samples,width,height])
  // Match the atlas to the rendered aspect ratio without repainting on every pixel of resize.
  const tileWidth = width && height && samples.length
    ? Math.max(8,Math.min(384,4*Math.round(width*filmstripTileHeight/(samples.length*height*4)))) : filmstripTileWidth
  const mediaKey = media && `${media}:${JSON.stringify([tileWidth,samples.map(({pose})=>pose),layer.attrs['data-fit']])}`
  return <span ref={ref} className={styles.artwork} aria-hidden="true" inert>
    {media && samples.length ? <><LayerSwatch layer={layer}/><MediaFilmstrip key={mediaKey} kind={layer.kind} fit={layer.attrs['data-fit']} url={media} samples={samples} visible={visible} tileWidth={tileWidth}/></>
      : srcDoc ? <iframe className={styles.thumbnail} title={`${layer.name} preview`} srcDoc={srcDoc} sandbox=""
          referrerPolicy="no-referrer" loading="lazy" tabIndex={-1}/>
      : <LayerSwatch layer={layer}/>}
  </span>
}
