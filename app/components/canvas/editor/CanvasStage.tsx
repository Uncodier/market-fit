import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CanvasFrame, type CanvasFrameHandle } from '../CanvasFrame'
import type { CanvasDocument, CanvasElement, CanvasGeometry, CanvasLayer, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { sampleCanvasGeometry, sampleCanvasLayer } from '@/lib/canvas/runtime'
import { CanvasClock } from './clock'
import { Minus, Plus } from '@/app/components/ui/icons'
import { Action, IconAction } from './controls'
import { captureStagePointer, dragGeometry, type Handle } from './geometry'
import type { CanvasDraftSession } from './draft-session'
import { shelfDragType } from './shelf-drag'
import { useStageTextEdit } from './use-stage-text-edit'
import type { FrameNestedSelection } from '@/lib/canvas/frame-document'

const handles: readonly Handle[] = ['nw','n','ne','e','se','s','sw','w']
const moveThreshold = 3 // CSS pixels, independent of stage zoom
type Drag = {
  handle:Handle; id:number; owner:HTMLElement; x:number; y:number; moved:boolean
  delta:NonNullable<ReturnType<typeof captureStagePointer>>; pose:CanvasGeometry; yOffset:number; time:number; layerId:string; source:string
}
type Props = {
  doc: CanvasDocument; layer?: CanvasLayer; session: CanvasDraftSession; clock: CanvasClock; compact: boolean; mode:'design'|'preview';
  nestedSelection?: FrameNestedSelection;
  fullscreen?: boolean;
  onTogglePlayback?: () => void;
  onSelect:(id:string, element?:CanvasElement)=>void; patch:(id:string,p:CanvasLayerPatch)=>void;
  onPoseEdit:(id:string,time:number,changes:Partial<CanvasGeometry>,focus?:HTMLElement)=>void;
  onShelfDrop:(token:string,pos:{x:number;y:number})=>void; dragging:boolean; report:(message:string)=>void
}

export function CanvasStage({ doc,layer,nestedSelection,session,clock,compact,mode,fullscreen,onSelect,onTogglePlayback,patch,onPoseEdit,onShelfDrop,dragging,report }: Props) {
  const { time, playing } = useSyncExternalStore(clock.subscribe,clock.get,clock.get)
  const [zoom,setZoom] = useState(1)
  const [ghost,setGhost] = useState<CanvasGeometry|null>(null)
  const [size,setSize] = useState({w:480,h:280})
  const viewport = useRef<HTMLDivElement>(null), board = useRef<HTMLDivElement>(null)
  const frame = useRef<CanvasFrameHandle>(null), drag = useRef<Drag|null>(null), suppressPick = useRef(false)
  const textEdit = useStageTextEdit({doc,session,clock,frame,active:mode==='design'&&session.editable&&!playing,layerId:layer?.id,onSelect,patch,report})
  useEffect(() => {
    const el = viewport.current; if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const {width:w,height:h} = entry.contentRect
      if(w > 0 && h > 0) setSize(prev=>prev.w===w && prev.h===h ? prev : {w,h})
    })
    observer.observe(el); return () => observer.disconnect()
  }, [])
  const w = doc.width || 1920, h = doc.height || 1080
  const fit = Math.min(size.w/w,size.h/h), width=Math.max(1, fit*w*zoom), height=Math.max(1,fit*h*zoom)
  const sample = layer ? sampleCanvasLayer(layer,time) : null
  const pose = ghost ?? sample
  const visual = !fullscreen && layer && sample?.visible && mode==='design' && layer.kind !== 'audio'
  const editable = !!layer && session.editable && layer.editable && !layer.locked && !playing
  const movable = !!visual && editable && !textEdit.editing
  const resizable = movable && sample.scale === 1
  const cancel = useCallback(() => {
    const d=drag.current; if(!d)return
    drag.current=null; suppressPick.current=true; setGhost(null)
    if(d.owner.hasPointerCapture?.(d.id))d.owner.releasePointerCapture(d.id)
  },[])
  // A selection, playhead or document change must never retarget an in-flight drag.
  useLayoutEffect(()=>()=>cancel(),[layer,movable,time,cancel])
  function start(e:React.PointerEvent<HTMLElement>,handle:Handle) {
    if (!sample || !layer || !board.current || !movable || (handle!=='move'&&!resizable) || drag.current || e.button!==0 || e.isPrimary===false) return
    const owner=e.currentTarget, delta=captureStagePointer(owner,board.current,w,e.pointerId,e.clientX,e.clientY)
    if(!delta)return
    e.preventDefault();e.stopPropagation();suppressPick.current=false
    const pose=sampleCanvasGeometry(layer,time)
    drag.current = {handle,id:e.pointerId,owner,x:e.clientX,y:e.clientY,moved:false,pose,yOffset:sample.y-pose.y,time,delta,layerId:layer.id,source:doc.source}
    setGhost(sample)
  }
  function progress(e:React.PointerEvent,done:boolean) {
    const d=drag.current; if (!d || d.id !== e.pointerId || !layer) return
    e.stopPropagation()
    if (!movable || layer.id!==d.layerId || d.time!==clock.get().time || d.source!==session.getState().source) { cancel(); return }
    const {dx,dy}=d.delta(e.clientX,e.clientY)
    d.moved ||= d.handle==='move' ? Math.hypot(e.clientX-d.x,e.clientY-d.y)>=moveThreshold : dx!==0||dy!==0
    const g=dragGeometry(d.pose,d.handle,dx,dy,e.shiftKey)
    if (!done) { if(d.moved)setGhost({...g,y:g.y+d.yOffset}); return }
    drag.current=null; setGhost(null); suppressPick.current=d.moved
    if (!d.moved || (!dx&&!dy)) return
    try { onPoseEdit(d.layerId,d.time,g,d.owner) }
    catch (e) { report(e instanceof Error?e.message:'Cannot move this layer.') }
  }
  function pick(e:React.MouseEvent,kind:'select'|'text') {
    if(e.button===0 && e.detail>0 && !suppressPick.current)frame.current?.pickAt(kind,e.clientX,e.clientY)
  }
  const cancelPointer=(e:React.PointerEvent)=>{if(drag.current && drag.current.id===e.pointerId)cancel()}
  const dragProps = {onPointerMove:(e:React.PointerEvent)=>progress(e,false),onPointerUp:(e:React.PointerEvent)=>progress(e,true),
    onPointerCancel:cancelPointer,onLostPointerCapture:cancelPointer}
  return <section aria-label="Composition viewer" className="min-w-0 space-y-2">
    <div ref={viewport} className={`${zoom > 1 ? 'overflow-auto' : 'overflow-clip'} overscroll-contain rounded-xl border border-border/50 bg-secondary/60 ${compact?'h-[clamp(10rem,24vw,15rem)]':'h-[clamp(16rem,46dvh,38rem)]'}`}>
      <div className="grid min-h-full min-w-full place-items-center" style={{width:Math.max(width,size.w),height:Math.max(height,size.h)}}>
        <div ref={board} inert={fullscreen} className="relative isolate overflow-hidden bg-white shadow-lg" style={{width,height}}>
          <CanvasFrame ref={frame} className={ghost ? 'pointer-events-none' : undefined} document={doc} mode={mode} timeMs={time} playing={playing} canvasId={session.snapshot.id} version={textEdit.version} onSelect={onSelect} onTogglePlayback={onTogglePlayback} onEditText={textEdit.start} onTextEdit={textEdit.receive} gesture={ghost&&layer?{...ghost,layerId:layer.id}:null} nestedSelection={fullscreen?undefined:nestedSelection}/>
          {visual && pose && <div className="pointer-events-none absolute ring-2 ring-inset ring-sky-400" style={{left:`${pose.x/w*100}%`,top:`${pose.y/h*100}%`,width:`${pose.w/w*100}%`,height:`${pose.h/h*100}%`,transform:`rotate(${pose.rotate}deg) scale(${sample.scale})`}}>
            {/* Keep a grabbable center between the handles even for a thin mark at Fit zoom. */}
            {movable && <div className="absolute left-1/2 top-1/2 h-full min-h-7 w-full min-w-7 -translate-x-1/2 -translate-y-1/2">
              <button type="button" aria-label={`Move ${layer.name}`} className="pointer-events-auto absolute inset-0 h-full w-full touch-none select-none cursor-move bg-transparent"
                onPointerDown={e=>start(e,'move')} {...dragProps} onClick={e=>pick(e,'select')} onDoubleClick={e=>pick(e,'text')}/>
              {resizable && handles.map(handle=><button type="button" key={handle} aria-label={`Resize ${layer.name} ${handle}`} tabIndex={-1}
                className="pointer-events-auto absolute h-3 w-3 touch-none rounded-sm border border-sky-500 bg-white"
                style={{left:handle.includes('w')?'0%':handle.includes('e')?'100%':'50%',top:handle.includes('n')?'0%':handle.includes('s')?'100%':'50%',transform:'translate(-50%, -50%)',cursor:`${handle}-resize`}}
                onPointerDown={e=>start(e,handle)} {...dragProps} />)}
            </div>}
          </div>}
          {dragging && session.editable && <div role="region" aria-label="Drop on composition" className="absolute inset-0 z-20 grid place-items-center bg-sky-400/10 ring-2 ring-inset ring-sky-400"
            onDragOver={e=>{if(e.dataTransfer.types.includes(shelfDragType)){e.preventDefault();e.dataTransfer.dropEffect='copy'}}}
            onDrop={e=>{
              e.preventDefault();e.stopPropagation()
              const rect=e.currentTarget.getBoundingClientRect(),token=e.dataTransfer.getData(shelfDragType)
              if(!token||!rect.width||!rect.height)return
              onShelfDrop(token,{x:Math.round((e.clientX-rect.left)*w/rect.width),y:Math.round((e.clientY-rect.top)*h/rect.height)})
            }}><span className="pointer-events-none rounded bg-black/75 px-3 py-1 text-xs font-medium text-white">Drop to place</span></div>}
        </div>
      </div>
    </div>
    {!compact && <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      <span className="mr-auto">{doc.managed?`${w} × ${h} · ${doc.fps} fps`:'Custom HTML'}</span>
      <IconAction label="Zoom out" disabled={zoom<=0.25} onClick={()=>setZoom(z=>Math.max(.25,z/1.25))}><Minus size={16}/></IconAction>
      <Action variant="ghost" className="tabular-nums" title="Fit stage to viewer" onClick={()=>setZoom(1)}>Fit · {Math.round(width / w * 100)}%</Action>
      <IconAction label="Zoom in" disabled={zoom>=4} onClick={()=>setZoom(z=>Math.min(4,z*1.25))}><Plus size={16}/></IconAction>
    </div>}
    {mode==='preview' && !fullscreen && <p className="text-xs text-muted-foreground">Isolated preview. Authored scripts and external resources do not run.</p>}
    {movable && !resizable && <p className="text-xs text-muted-foreground">Use the inspector to resize during a zoom transition.</p>}
  </section>
}