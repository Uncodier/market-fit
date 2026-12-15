import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type Ref } from 'react'
import { ZoomIn, ZoomOut } from '@/app/components/ui/icons'
import type { CanvasDocument, CanvasLayer, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { LayerArtwork } from './LayerArtwork'
import { CanvasClock, clamp, formatTime } from './clock'
import styles from './editor-layout.module.css'
import layout from './canvas-timeline.module.css'
import { dragClip } from './geometry'
import { TimelineTrackHeader, type Marker, type Position, type Reorder } from './TimelineTrackHeader'
import { shelfDragType } from './shelf-drag'
import { useTimelineMedia } from './use-timeline-media'

const minZoom = 100, maxZoom = 400, zoomStep = 25

type TrackProps = { layer:CanvasLayer; selected:boolean; duration:number; select:(id:string,extend?:boolean)=>void; patch:(id:string,p:CanvasLayerPatch)=>void; editable:boolean; report:(s:string)=>void }
type Drag = {kind:'clip'|'in'|'out'; x:number; width:number; ptr:number; start:number; end:number}
function Track({ doc, layer:l,selected,duration,select,patch,editable,report,index,marker,layers,mark,onReorder,media }:TrackProps & {
  doc:CanvasDocument;index:number;marker?:Position;layers:CanvasLayer[];mark:(m:Marker|null)=>void;onReorder:Reorder;media?:string
}) {
  const area=useRef<HTMLDivElement>(null),drag=useRef<Drag|null>(null)
  const [ghost,setGhost]=useState<{inMs:number;outMs:number}|null>(null)
  const bounds=ghost??l
  const cancel=()=>{drag.current=null;setGhost(null)}
  function start(e:React.PointerEvent,kind:Drag['kind']) {
      // A touch may just be a swipe through the list. Select a tap or committed drag instead.
      if(e.pointerType!=='touch')select(l.id)
      const width=area.current?.getBoundingClientRect().width
      if(e.button!==0 || !editable || !width || !l.editable || l.locked)return
      e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);drag.current={kind,x:e.clientX,width,ptr:e.pointerId,start:l.inMs,end:l.outMs}
  }
  const events={onPointerMove(e:React.PointerEvent) {
      const d=drag.current;if(!d || d.ptr!==e.pointerId)return
      setGhost(dragClip(d.start,d.end,duration,(e.clientX-d.x)*duration/d.width,d.kind))
    },onPointerUp(e:React.PointerEvent) {
      const d=drag.current;if(!d || d.ptr!==e.pointerId)return
      cancel();if(!editable||!l.editable||l.locked||d.x===e.clientX)return
      if(e.pointerType==='touch')select(l.id)
      try{patch(l.id,dragClip(d.start,d.end,duration,(e.clientX-d.x)*duration/d.width,d.kind))}catch(err){report(err instanceof Error?err.message:'Cannot move this clip.')}
    },onPointerCancel:cancel,onLostPointerCapture:cancel,
  }
  return <div className={layout.track} data-track-index={index} data-insert={marker}>
    <TimelineTrackHeader layers={layers} index={index} editable={editable} mark={mark} onReorder={onReorder}>
      <button type="button" className={`${layout.label} truncate text-left font-medium`} title={l.name} onClick={e=>select(l.id,e.shiftKey||e.metaKey||e.ctrlKey)} aria-pressed={selected} data-timeline-playback-target={selected||undefined}>{l.name}</button>
    </TimelineTrackHeader>
    <div ref={area} className={`${layout.lane} relative overflow-hidden rounded`}>
      <div className={styles.clip} data-kind={l.kind} data-selected={selected} style={{left:`${100*bounds.inMs/duration}%`,width:`${100*(bounds.outMs-bounds.inMs)/duration}%`}}>
        {editable&&<button type="button" tabIndex={-1} className={`${styles.trimHandle} w-2 shrink-0 cursor-ew-resize bg-foreground/15`} aria-label={`Trim start of ${l.name}`} {...events} onClick={()=>select(l.id)} onPointerDown={e=>start(e,'in')}/>}
        <div className={layout.clipContent}>
          <LayerArtwork doc={doc} layer={l} media={media} frozen={!!ghost}/>
          <button type="button" className={styles.clipBody} aria-label={`Clip: ${l.name}`} data-timeline-playback-target={selected||undefined} onClick={()=>select(l.id)} {...events} onPointerDown={e=>start(e,'clip')}><span>{l.name} · {formatTime(bounds.outMs-bounds.inMs)}</span></button>
        </div>
        {editable&&<button type="button" tabIndex={-1} className={`${styles.trimHandle} w-2 shrink-0 cursor-ew-resize bg-foreground/15`} aria-label={`Trim end of ${l.name}`} {...events} onClick={()=>select(l.id)} onPointerDown={e=>start(e,'out')}/>}
        {l.keys.map((key,i)=><span key={i} className="pointer-events-none absolute bottom-0 h-1.5 w-1.5 rotate-45 bg-primary" style={{left:`${key.t*100/(l.outMs-l.inMs)}%`}} />)}
      </div>
    </div>
  </div>
}
function Scrubber({clock,duration,zoom,reveal}:{clock:CanvasClock;duration:number;zoom:number;reveal:(time:number)=>void}) {
  const {time}=useSyncExternalStore(clock.subscribe,clock.get,clock.get)
  const divisions = Math.ceil(4 * zoom)
  return <div className={`${styles.scrubber} ${layout.scrubber}`}><div aria-hidden="true" className={`${styles.ruler} ${layout.ruler}`}
    style={{backgroundSize:`${100 / (divisions * 10)}% 4px`}}>{Array.from({length:divisions+1},(_,i)=><span key={i}
      className={layout.tick} style={{left:`${100*i/divisions}%`}}>{Number((duration*i/divisions/1000).toFixed(2))}s</span>)}</div>
    <input aria-label="Playhead (ms)" data-timeline-playback-target type="range" min={0} max={duration} step={1} value={time} onChange={e=>{
      const next=Number(e.target.value);clock.seek(next);reveal(next)
    }}/>
    <i aria-hidden="true" style={{left:`${time/duration*100}%`}}/>
  </div>
}
function Playhead({clock,duration,axisRef}:{clock:CanvasClock;duration:number;axisRef:Ref<HTMLDivElement>}) {
  const {time}=useSyncExternalStore(clock.subscribe,clock.get,clock.get)
  return <div ref={axisRef} aria-hidden="true" className={layout.timeAxis}><div className={`${styles.playhead} absolute inset-y-0`} style={{left:`${time/duration*100}%`}}/></div>
}

function trackScrollActivity(list: HTMLDivElement | null) {
  if (!list) return
  let idleTimer: number | undefined
  const onScroll = () => {
    list.toggleAttribute('data-scrolling', true)
    window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(() => list.removeAttribute('data-scrolling'), 800)
  }
  list.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    list.removeEventListener('scroll', onScroll)
    window.clearTimeout(idleTimer)
  }
}

export function CanvasTimeline({doc,clock,ids,dragging,onShelfDrop,onReorder,actions,canvasId,version,...rest}:{doc:CanvasDocument;clock:CanvasClock;ids:string[];dragging:boolean;onShelfDrop:(token:string,time:number)=>void;onReorder:Reorder;actions?:ReactNode;canvasId?:string;version?:number}&Omit<TrackProps,'layer'|'selected'|'duration'>) {
  const [expanded,setExpanded]=useState(true)
  const media = useTimelineMedia(doc,expanded,canvasId,version)
  const [zoom,setZoom]=useState(minZoom)
  const axis=useRef<HTMLDivElement>(null)
  const list=useRef<HTMLDivElement>(null), scale=useRef<HTMLDivElement>(null), ruler=useRef<HTMLDivElement>(null)
  const zoomChanged=useRef(false)
  useLayoutEffect(()=>{
    const scrollport=list.current, viewport=scale.current
    if(!scrollport||!viewport)return
    // WebKit doesn't mirror scrollbar-gutter on a non-scrolling sibling. Use
    // the scrollport's client width so overlay and classic scrollbars work.
    const cleanup=trackScrollActivity(scrollport)
    const resize=()=>{viewport.style.width=`${scrollport.clientWidth}px`}
    resize()
    if(typeof ResizeObserver==='undefined')return cleanup
    const observer=new ResizeObserver(resize)
    observer.observe(scrollport)
    return ()=>{observer.disconnect();cleanup?.()}
  },[expanded])
  function syncRuler() {
    if(list.current&&ruler.current)ruler.current.style.transform=`translateX(${-list.current.scrollLeft}px)`
  }
  function revealTime(time:number) {
    const scrollport=list.current, viewport=ruler.current?.parentElement
    if(!scrollport||!viewport||!ruler.current)return
    const x=time/doc.durationMs*ruler.current.getBoundingClientRect().width
    if(x<scrollport.scrollLeft||x>scrollport.scrollLeft+viewport.clientWidth){
      scrollport.scrollLeft=x-viewport.clientWidth/2
      syncRuler()
    }
  }
  useLayoutEffect(()=>{
    const scrollport=list.current, strip=ruler.current, viewport=strip?.parentElement
    if(!scrollport||!strip||!viewport)return
    if(zoomChanged.current){
      zoomChanged.current=false
      scrollport.scrollLeft=clock.get().time/doc.durationMs*strip.getBoundingClientRect().width-viewport.clientWidth/2
    }
    strip.style.transform=`translateX(${-scrollport.scrollLeft}px)`
  },[expanded,zoom,clock,doc.durationMs])
  function changeZoom(next:number){
    if(next===zoom)return
    zoomChanged.current=true
    setZoom(next)
  }
  const layers=useMemo(()=>[...doc.layers].reverse(),[doc.layers])
  const [marker,setMarker]=useState<(Marker & {layers:CanvasLayer[]})|null>(null)
  const mark=(m:Marker|null)=>setMarker(previous=>{
    if(!m)return null
    if(previous?.layers===layers&&previous.index===m.index&&previous.position===m.position)return previous
    return {...m,layers}
  })
  return <section className={`${styles.timeline} ${layout.timeline}`} aria-label="Timeline" data-expanded={expanded}
    style={{height:expanded?`min(${4.5+2.75*doc.layers.length}rem, 40dvh)`:undefined,'--timeline-zoom':zoom/minZoom} as CSSProperties}>
    <div className={layout.heading}><button type="button" className={`${layout.toggle} text-left text-sm font-semibold`} aria-expanded={expanded} onClick={()=>{mark(null);setExpanded(!expanded)}}>
      <span aria-hidden="true">{expanded?'▾':'▸'} </span>Timeline · {doc.layers.length} tracks
    </button>{expanded&&<div className={layout.zoom} role="group" aria-label="Timeline zoom controls">
      <button type="button" aria-label="Zoom out timeline" disabled={zoom===minZoom} onClick={()=>changeZoom(zoom-zoomStep)}><ZoomOut size={16}/></button>
      <input type="range" aria-label="Timeline zoom" aria-valuetext={`${zoom}%`} min={minZoom} max={maxZoom} step={zoomStep} value={zoom} onChange={e=>changeZoom(Number(e.target.value))}/>
      <button type="button" aria-label="Zoom in timeline" disabled={zoom===maxZoom} onClick={()=>changeZoom(zoom+zoomStep)}><ZoomIn size={16}/></button>
      <span aria-hidden="true">{zoom}%</span>
    </div>}<div className={layout.actions}>{actions}</div></div>
    {expanded&&<>
      <div ref={scale} className={layout.scale}><div className={layout.rulerViewport}><div ref={ruler} className={layout.rulerStrip}>
        <Scrubber clock={clock} duration={doc.durationMs} zoom={zoom/minZoom} reveal={revealTime}/>
      </div></div></div>
      <div ref={list} role="region" aria-label="Track list" tabIndex={0} className={layout.trackList} data-zoomed={zoom>minZoom||undefined} data-shelf-drop={dragging||undefined} onScroll={syncRuler}
        onKeyDown={e=>{if(e.target===e.currentTarget&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(e.key))e.stopPropagation()}}
        onDragOver={e=>{if(dragging&&rest.editable&&e.dataTransfer.types.includes(shelfDragType)){e.preventDefault();e.dataTransfer.dropEffect='copy'}}} onDrop={e=>{
          if(!dragging||!rest.editable)return
          const token=e.dataTransfer.getData(shelfDragType), rect=axis.current?.getBoundingClientRect()
          if(!token||!rect?.width)return
          e.preventDefault();e.stopPropagation()
          onShelfDrop(token,clamp(Math.round((e.clientX-rect.left)/rect.width*doc.durationMs),0,doc.durationMs-1))
        }}>
        <div className={layout.tracks}>
          {layers.map((l,index)=><Track {...rest} key={l.editable?`id:${l.id}`:`range:${l.range.start}`} doc={doc} layer={l} index={index} media={media(layers.length-1-index)}
            marker={rest.editable&&marker?.layers===layers&&marker.index===index?marker.position:undefined}
            layers={layers} mark={mark} onReorder={onReorder}
            selected={ids.includes(l.id)} duration={doc.durationMs}/>)}
          <Playhead clock={clock} duration={doc.durationMs} axisRef={axis}/>
        </div>
      </div>
    </>}
  </section>
}