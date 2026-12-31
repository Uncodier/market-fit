import { forwardRef, lazy, Suspense, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { Button } from '@/app/components/ui/button'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { Badge } from '@/app/components/ui/badge'
import { TopBarActionPortal } from '@/app/components/navigation/topbar-primary-actions'
import { canvasBreadcrumbId } from '@/app/components/navigation/canvas-breadcrumb'
import { Undo, Redo, SaveIcon, PanelRightClose, PanelRightOpen, ClipboardList, Maximize, X } from '@/app/components/ui/icons'
import { parseCanvasDocument, deleteCanvasLayer, duplicateCanvasLayer, editCanvasLayer, insertCanvasLayer, reorderCanvasLayer, reorderCanvasLayerRelative, type CanvasLayerEdit } from '@/lib/canvas/document'
import { indexedCanvasBindings } from '@/lib/canvas/binding-manifest'
import { canvasPresetShape } from '@/lib/canvas/preset-shape'
import { receiptSchema, type CanvasReceipt } from '@/lib/canvas/contracts'
import { type CanvasBinAsset } from '../CanvasMediaBin'
import type { CanvasEditorProps, CanvasEditorHandle } from './editor-contract'
import type { CanvasDraftSession } from './draft-session'
import { CanvasClock } from './clock'
import { sampleCanvasGeometry } from '@/lib/canvas/runtime'
import { videoPlacement } from '@/lib/canvas/video-size'
import { useVideoInsertion } from './use-video-insertion'
import { dragGeometry } from './geometry'
import { Action, IconAction } from './controls'
import { useViewerFullscreen } from './use-viewer-fullscreen'
import { useStudioHeight } from './use-studio-height'
import { usePlaybackShortcut } from './use-playback-shortcut'
import { ViewerTransport } from './ViewerTransport'
import { CanvasStage } from './CanvasStage'
import { CanvasInspector } from './CanvasInspector'
import { CanvasSettingsControl } from './CanvasSettingsControl'
import { EditorViewBar, isEditorView } from './EditorViewBar'
import { LayerPicker } from './LayerPicker'
import { MediaShelf, type ShelfTab } from './MediaShelf'
import { TrackActions } from './TrackActions'
import { SourceDiff } from './SourceDiff'
import { useEditorSelection, type ViewMode } from './use-editor-selection'
import { useDirtyNavigation } from './use-dirty-navigation'
import styles from './editor-layout.module.css'
import { CanvasMediaSlot } from './CanvasMediaSlot'
import { useShelfDrag, type RecordingKind, type ShelfLayer, type ShelfPlacement } from './shelf-drag'
import { addImageLabel, customFragmentLabel } from './InsertPalette'
import { CustomFragmentDialog } from './CustomFragmentDialog'
import { InsertImageDialog } from './InsertImageDialog'
import { useIsolatedCanvasAdapter } from './isolated-adapter'
import { useClipTransfer } from './clip-transfer'
import { PoseKeyframeDialog } from './PoseKeyframeDialog'
import { usePoseEdit } from './use-pose-edit'

const Source=lazy(()=>import('./SourcePanel').then(m=>({default:m.SourcePanel})))
const History=lazy(()=>import('./CanvasHistory').then(m=>({default:m.CanvasHistory})))
const Timeline=lazy(()=>import('./CanvasTimeline').then(m=>({default:m.CanvasTimeline})))
const RecordMedia=lazy(()=>import('./RecordCanvasMedia').then(m=>({default:m.RecordCanvasMedia})))
const pending=<p role="status" className="text-xs text-muted-foreground">Loading controls…</p>
const inputTarget=(el:EventTarget|null)=>el instanceof HTMLElement&&!!el.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')
type Props=CanvasEditorProps&{session:CanvasDraftSession;reload:()=>void;media:boolean}

export const EditorWorkspace=forwardRef<CanvasEditorHandle,Props>(function EditorWorkspace(props,ref){
  const {session,reload}=props,compact=props.detail==='compact',state=useSyncExternalStore(session.subscribe,session.getState,session.getState)
  const pageStudio=!compact&&props.surface==='page'
  const scope=useWorkspaceAccessSnapshot(), isolated=useIsolatedCanvasAdapter()
  const mediaTarget=isolated?{demoSite:isolated.siteId}:scope?.actor&&scope.siteId?{actor:scope.actor,site:scope.siteId}:null
  const [recording,setRecording]=useState<{kind:RecordingKind;at:number;place:ShelfPlacement;session:CanvasDraftSession}|null>(null)
  const recordingOpen=!compact&&recording?.session===session&&!!mediaTarget
  const [custom,setCustom]=useState<{place:ShelfPlacement;session:CanvasDraftSession}|null>(null)
  const customOpen=!compact&&custom?.session===session
  const [image,setImage]=useState<{place:ShelfPlacement;session:CanvasDraftSession}|null>(null)
  const imageOpen=!compact&&image?.session===session&&!!mediaTarget
  const recordOrigin=useRef<HTMLButtonElement|null>(null)
  const studioRef=useStudioHeight(pageStudio)
  useEffect(()=>{
    if(recordingOpen||!recordOrigin.current)return
    const origin=recordOrigin.current
    recordOrigin.current=null
    if(origin.isConnected)origin.focus({preventScroll:true})
  },[recordingOpen])
  const inspectorId=useId()
  const closeControl=useRef<HTMLButtonElement>(null)
  const inspectorTrigger=useRef<HTMLButtonElement>(null)
  const doc=useMemo(()=>parseCanvasDocument(state.source),[state.source]), clock=useMemo(()=>new CanvasClock(),[])
  const [requestedMode,setMode]=useState<ViewMode>('design'),mode=compact?'design':requestedMode
  const fullscreen=useViewerFullscreen(!compact&&mode!=='source'&&state.status!=='denied')
  const [shelfTab,setShelfTab]=useState<ShelfTab>('Assets'),[shelfExpanded,setShelfExpanded]=useState(false)
  const [assetSearchRequest,requestAssetSearch]=useState(0)
  const [notice,report]=useState(''),[inspector,setInspector]=useState(false)
  const [proposal,setProposal]=useState<{id:string;from:string;to:string}|null>(null)
  const navigation=useDirtyNavigation(session,report),{leave,guarded}=navigation
  const selection=useEditorSelection(session,doc,clock,mode,props),selected=selection.valid&&!selection.element&&selection.ids.length===1?selection.primary:undefined
  const targetLayer=useRef<string|undefined>(undefined);if(selected)targetLayer.current=selected.id
  const router=useRouter(),canEdit=session.editable
  const poseEdit=usePoseEdit({session,doc,clock,selected,allowed:mode==='design'&&!proposal&&!leave&&!recordingOpen&&!customOpen&&!imageOpen&&state.status!=='conflict',report})
  const pageTimeline=pageStudio&&doc.managed
  const spaceShortcut=pageTimeline&&!recordingOpen&&!customOpen&&!imageOpen&&!poseEdit.pending&&!leave&&!proposal&&state.status!=='denied'
  usePlaybackShortcut(studioRef,clock,spaceShortcut)
  const canInsert=canEdit&&!proposal&&!leave&&!poseEdit.pending, shelf=useShelfDrag(canInsert)
  const videoInsertion=useVideoInsertion(session,canInsert&&!recordingOpen&&!customOpen&&!imageOpen&&!compact&&state.status!=='conflict',report)
  const clipTransfer=useClipTransfer({
    scope:isolated?`demo:${isolated.siteId}`:scope?.actor&&scope.siteId?`live:${scope.actor}:${scope.siteId}`:null,
    session,clock,selected,select:selection.select,allowed:!compact&&canInsert&&doc.managed,
  })
  const status=state.buffered&&state.status==='saved'?'unsaved':state.status
  const statusLabel={saved:`Saved v${state.version}`,unsaved:'Unsaved',saving:'Saving…',failed:'Save failed',unknown:'Unconfirmed save',denied:'Canvas unavailable',conflict:'Conflict'}[status]
  useEffect(()=>{clock.setDuration(doc.durationMs)},[clock,doc.durationMs])
  useEffect(()=>{if(compact||mode==='source')clock.pause()},[compact,mode,clock])
  useEffect(()=>()=>clock.pause(),[clock])
  function safe(fn:()=>void) { try{fn();report('')}catch(e){report(e instanceof Error?e.message:'Unable to apply the change.')} }
  function switchDetails(action:()=>void){safe(()=>{if(session.reserved)throw new Error('Finish the pending operation first.');session.commitBuffer();action()})}
  function discard(){if(!session.discard())return false;selection.clear();setProposal(null);poseEdit.dismiss();return true}
  useImperativeHandle(ref,()=>({flush:()=>session.flush(true),isDirty:()=>session.isDirty,discard,clearSelection:selection.clear,getSelection:selection.get,flushSelection:selection.flushSelection,
    receiveReceipt(r:CanvasReceipt){
      const parsed=receiptSchema.safeParse(r)
      if(!parsed.success||!session.live||session.pinned||parsed.data.canvas_id!==session.snapshot.id||parsed.data.version<=session.getState().version)return
      // Never replace edits made after the Ask was submitted. Clean page editors
      // can reload the authorized head; card bindings retain their own conflict workflow.
      if(pageStudio&&!session.isDirty&&!proposal&&!poseEdit.pending&&!leave&&!recordingOpen&&!customOpen&&!imageOpen)reload()
      else session.markConflict(parsed.data.version)
    }
  }))
  function patch(id:string,p:CanvasLayerEdit){
    const layer=doc.layers.find(l=>l.id===id)
    if(!layer)throw new Error('Layer unavailable.')
    if(p.inMs!==undefined||p.outMs!==undefined){
      const a=p.inMs??layer.inMs,b=p.outMs??layer.outMs
      if(b-a!==layer.outMs-layer.inMs){const removed=layer.keys.filter(k=>k.t+layer.inMs<a||k.t+layer.inMs>=b)
        if(removed.length){if(!window.confirm(`Trim and discard ${removed.length} keyframe(s) at clip-local ${removed.map(k=>k.t).join(', ')} ms?`))throw new Error('Trim cancelled.');p={...p,discardKeys:true}}
      }
    }
    session.edit(editCanvasLayer(doc,id,p),doc.source)
  }
  function operate(action:'duplicate'|'forward'|'backward'|'delete') {
    if(!selected)return
    const id=selected.id
    if(action==='delete'){session.edit(deleteCanvasLayer(doc,id),doc.source);selection.clear()}
    else if(action==='duplicate'){const fresh=crypto.randomUUID();session.edit(duplicateCanvasLayer(doc,id,fresh),doc.source);selection.select(fresh)}
    else session.edit(reorderCanvasLayer(doc,id,action),doc.source)
  }
  function insert(n:ShelfLayer,sourceDoc=doc) {
    if(!session.editable||!canInsert)return
    const id=crypto.randomUUID(),to=insertCanvasLayer(sourceDoc,{...n,inMs:Math.min(n.inMs??clock.get().time,sourceDoc.durationMs-1),id})
    if(!sourceDoc.managed){setProposal({from:sourceDoc.source,to,id});return}
    session.edit(to,sourceDoc.source);selection.select(id)
  }
  function insertImage(asset:CanvasBinAsset,place:ShelfPlacement,size=asset.imageSize) {
    session.commitBuffer()
    const current=parseCanvasDocument(session.getState().source)
    // A catalog listing has no intrinsic dimensions. The frame contains the
    // image within this box; only a checked intake receipt can size the layer.
    const {width,height}=size??{width:360,height:360}
    const scale=Math.min(1,360/width,360/height,current.width/width,current.height/height)
    insert({...place,kind:'image',assetId:asset.id,name:asset.name,workspaceImageDigest:asset.workspaceImageDigest,
      width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))},current)
  }
  function addAsset(asset:CanvasBinAsset,place:ShelfPlacement={}) {
    if(!session.editable||!canInsert)return
    if(asset.kind==='font'){
      const text=doc.layers.find(l=>l.id===targetLayer.current);if(text?.kind!=='text')throw new Error('Select a text layer first, then apply this font.')
      patch(text.id,{fontAssetId:asset.id});selection.select(text.id);return
    }
    if(asset.kind==='image'&&asset.workspaceImageDigest){insertImage(asset,place);return}
    const layer={kind:asset.kind,assetId:asset.id,name:asset.name,workspaceVideoDigest:asset.workspaceVideoDigest,...place}
    if(asset.kind!=='video'){insert(layer);return}
    if(!mediaTarget)throw new Error('Workspace video unavailable.')
    session.commitBuffer()
    const current=parseCanvasDocument(session.getState().source),inMs=place.inMs??clock.get().time
    videoInsertion.insert(asset,mediaTarget,size=>insert({...layer,...videoPlacement(current,size,place),inMs},current))
  }
  function startRecording(kind:RecordingKind,place:ShelfPlacement={}) {
    if(!mediaTarget||!canInsert||!doc.managed||recordingOpen||imageOpen)return
    safe(()=>{
      session.commitBuffer();clock.pause()
      recordOrigin.current=studioRef.current?.querySelector<HTMLButtonElement>(`button[aria-label="New ${kind}"]`)??null
      setRecording({kind,at:place.inMs??clock.get().time,place,session})
    })
  }
  function insertRecording(asset:CanvasBinAsset,durationMs:number) {
    if(!recording||recording.session!==session||!canInsert)throw new Error('The asset is saved, but this Canvas is not editable right now.')
    session.commitBuffer()
    const source=session.getState().source, current=parseCanvasDocument(source)
    if(!current.managed)throw new Error('The asset is saved. Add a managed stage before inserting it.')
    const id=crypto.randomUUID(), inMs=Math.min(recording.at,current.durationMs-1)
    const outMs=Math.min(current.durationMs,inMs+durationMs)
    const place=recording.kind==='video'?videoPlacement(current,asset.videoSize??null,recording.place):recording.place
    session.edit(insertCanvasLayer(current,{...place,id,kind:recording.kind,assetId:asset.id,name:asset.name,workspaceVideoDigest:asset.workspaceVideoDigest,inMs,outMs}),source)
    selection.select(id)
  }
  function drop(token:string,place:ShelfPlacement){
    const item=shelf.takeDrop(token)
    if(!item||!session.editable)return
    if(item.type==='recording')startRecording(item.kind,place)
    else if(item.type==='custom')openCustom(place)
    else if(item.type==='image')openImage(place)
    else safe(()=>item.type==='asset'?addAsset(item.asset,place):insert({...item.layer,...place}))
  }
  function openCustom(place:ShelfPlacement={}){
    if(!session.editable||!canInsert||customOpen||recordingOpen||imageOpen)return
    clock.pause()
    setCustom({place:{...place,inMs:place.inMs??clock.get().time},session})
  }
  function openImage(place:ShelfPlacement={}) {
    if(!mediaTarget||!canInsert||customOpen||recordingOpen||imageOpen)return
    safe(()=>{
      session.commitBuffer();clock.pause()
      setImage({place:{...place,inMs:place.inMs??clock.get().time},session})
    })
  }
  function changeView(next:ViewMode,onChanged?:()=>void){
    safe(()=>{
      if(session.reserved)throw new Error('Finish the pending operation first.')
      session.commitBuffer();clock.pause()
      setMode(next);onChanged?.()
    })
  }
  function changeShelf(next:ShelfTab,onChanged?:()=>void){
    safe(()=>{
      if(session.reserved)throw new Error('Finish the pending operation first.')
      if(next==='History'){session.commitBuffer();clock.pause()}
      setShelfTab(next);setShelfExpanded(true)
      onChanged?.()
    })
  }
  function latest(){if(props.onEditLatest)props.onEditLatest();else router.push(`/canvas/${props.canvasId}`)}
  function openCopy(r:CanvasReceipt){if(props.onOpenCopy)props.onOpenCopy(r);else router.push(`/canvas/${r.canvas_id}`)}
  function onKey(e:React.KeyboardEvent){
    if(e.defaultPrevented||fullscreen.active||recordingOpen||customOpen||imageOpen||poseEdit.pending)return
    const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey
    if(!compact&&!leave&&!proposal&&!session.reserved&&mod&&key==='k'&&!e.altKey&&!e.shiftKey&&!e.nativeEvent.isComposing){
      e.preventDefault();e.stopPropagation()
      if(!e.repeat)changeShelf('Assets',()=>requestAssetSearch(n=>n+1))
      return
    }
    if(inputTarget(e.target)){if(props.surface==='embedded')e.stopPropagation();return}
    if(mod&&key==='s'){e.preventDefault();e.stopPropagation();void session.flush().catch(e=>report(e.message));return}
    if(!canEdit)return
    if(mod&&(key==='z'||key==='y')){e.preventDefault();e.stopPropagation();safe(()=>key==='z'&&!e.shiftKey?session.undo():session.redo());return}
    if((e.target instanceof Element&&e.target.closest('[role="tablist"],[role="radiogroup"],aside'))||!selected||mode!=='design'||selected.locked||!selected.editable||selection.ids.length!==1)return
    if(key==='delete'||key==='backspace'){e.preventDefault();e.stopPropagation();safe(()=>operate('delete'));return}
    const step=e.shiftKey?10:1
    if(!mod&&!e.altKey&&['arrowleft','arrowright','arrowup','arrowdown'].includes(key)){
      const {time,playing}=clock.get()
      if(playing || time<selected.inMs || time>=selected.outMs || selected.hidden || selected.kind==='audio')return
      e.preventDefault();e.stopPropagation()
      const pose=sampleCanvasGeometry(selected,time), dx=key==='arrowleft'?-step:key==='arrowright'?step:0, dy=key==='arrowup'?-step:key==='arrowdown'?step:0
      safe(()=>poseEdit.requestPose(selected.id,time,dragGeometry(pose,'move',dx,dy,false)))
    }
  }
  const panelOpen=!compact&&!recordingOpen&&inspector&&!!selected&&mode==='design'&&!leave&&!proposal&&state.status!=='denied'
  const inspectLayer=selected&&mode==='design'&&(compact||panelOpen)?selected:undefined
  const svgMedia=useMemo(()=>{
    if(compact||inspectLayer?.kind!=='svg')return false
    try{return indexedCanvasBindings(doc).some(binding=>binding.kind==='svg'&&binding.layer===inspectLayer.id)}catch{return false}
  },[compact,doc,inspectLayer])
  useEffect(()=>{if(panelOpen&&!document.activeElement?.closest('[role="tablist"]'))closeControl.current?.focus({preventScroll:true})},[panelOpen])
  if(state.status==='denied')return <p role="alert" className="p-4">Canvas unavailable. <Action onClick={reload}>Check access</Action></p>
  const layerPicker=<LayerPicker doc={doc} id={selected?.id} onSelect={id=>safe(()=>{session.commitBuffer();if(id)selection.select(id);else selection.clear()})}/>
  const inspectorFields=inspectLayer&&<CanvasInspector key={inspectLayer.id} session={session} clock={clock} layer={inspectLayer}
    shape={canvasPresetShape(doc,inspectLayer)} svgMedia={svgMedia} compact={compact} report={report} patch={p=>patch(inspectLayer.id,p)}
    onPoseEdit={(time,changes,focus)=>poseEdit.requestPose(inspectLayer.id,time,changes,focus)}/>
  const statusBadges=<>
    <Badge role="status" className="min-w-0 max-w-full" variant={status==='conflict'||status==='failed'?'destructive':'secondary'}><span className="truncate">{statusLabel}{pageStudio&&status!=='saved'&&` · v${state.version}`}</span></Badge>
    {(!canEdit||session.pinned)&&<Badge variant="outline" className="min-w-0"><span className="truncate">{session.snapshot.archived_at?'Archived':session.pinned?'Immutable revision':'Read-only'}</span></Badge>}
  </>
  const editLatest=session.pinned&&!session.snapshot.archived_at&&(props.surface==='page'||props.onEditLatest)
    ? <Action onClick={()=>guarded(latest)}>Edit latest</Action> : null
  const editActions=<div role="group" aria-label="Edit commands" className="flex shrink-0 items-center gap-1" inert={session.reserved}>
    <IconAction label="Undo edit" disabled={!session.canUndo} onClick={()=>safe(()=>session.undo())}><Undo className="h-4 w-4"/></IconAction>
    <IconAction label="Redo edit" disabled={!session.canRedo} onClick={()=>safe(()=>session.redo())}><Redo className="h-4 w-4"/></IconAction>
    {(canEdit||state.status==='unknown')&&<IconAction label={state.status==='unknown'?'Check save status':'Save now'} data-permission={state.status==='unknown'?undefined:'update'} disabled={state.status==='saving'||state.status==='conflict'} onClick={()=>void session.flush().catch(e=>report(e.message))}><SaveIcon size={16}/></IconAction>}
    {pageStudio&&editLatest}
  </div>
  const changeEditorTab=(value:string)=>{if(isEditorView(value))changeView(value)}
  function closeInspector(){setInspector(false);inspectorTrigger.current?.focus({preventScroll:true})}
  return <div ref={studioRef} data-canvas-studio={!compact||undefined} data-inspecting={panelOpen||undefined} data-fit={pageStudio||undefined} role="region" aria-label="Canvas editor" tabIndex={0} className={compact?"min-w-0 space-y-3 p-2 text-foreground sm:p-3":styles.studio} onKeyDown={onKey}
    onPointerDown={e=>{if(props.surface==='embedded')e.stopPropagation()}} onMouseDown={e=>{if(props.surface==='embedded')e.stopPropagation()}} onClick={e=>{if(props.surface==='embedded')e.stopPropagation()}}
    onWheel={e=>{if(props.surface==='embedded')e.stopPropagation()}} onDragEnd={shelf.endDrag}>
    <div hidden={recordingOpen} className={recordingOpen?undefined:compact?"contents":styles.editingArea}>
      {pageStudio?<TopBarActionPortal slotId={canvasBreadcrumbId(props.canvasId,props.version)}>
        <h1 aria-current="page" title={session.snapshot.title} className="min-w-0 truncate text-base font-semibold md:text-2xl">{session.snapshot.title}</h1>
        <div className="flex min-w-0 items-center gap-1 md:shrink-0">{statusBadges}</div>
      </TopBarActionPortal>:<header className={compact?"space-y-2":styles.toolbar}>
        <div className="flex min-w-0 flex-wrap items-center gap-2"><h2 className="mr-auto truncate text-base font-semibold">{session.snapshot.title}</h2>{statusBadges}</div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Editor actions" inert={session.reserved}>
          {compact&&editActions}
          {compact&&props.onEditMode&&<Action onClick={()=>switchDetails(props.onEditMode!)}>Edit mode</Action>}
          {editLatest}
          {props.surface==='embedded'&&!compact&&<Action onClick={()=>guarded(()=>router.push(`/canvas/${props.canvasId}${props.version?`?version=${props.version}`:''}`))}>Open full screen</Action>}
          {props.surface==='embedded'&&props.onClose&&<Action disabled={session.reserved} onClick={()=>!compact?safe(()=>{session.commitBuffer();props.onClose?.()}):guarded(props.onClose!)}>Done</Action>}
        </div>
      </header>}
      {navigation.warnBeforeTraversal&&<p role="status">Save before using browser Back or Forward. This browser cannot protect unsaved edits during history navigation.</p>}
      {(notice||state.error)&&<p role="alert" className="rounded-lg border p-2 text-sm">{notice||state.error}{state.status==='conflict'&&!compact&&<Action onClick={()=>{clock.pause();setShelfTab('History');setShelfExpanded(true)}}>Compare revisions</Action>}</p>}
      {videoInsertion.busy&&<p role="status" className="text-xs text-muted-foreground">Reading video dimensions…</p>}
      {leave&&<div role="alertdialog" aria-label="Unsaved draft" className="space-y-2 rounded-xl border p-3"><p>Resolve this draft before leaving.</p><div className="flex flex-wrap gap-1"><Action onClick={()=>void navigation.save(leave)}>Save and continue</Action>
        <Action onClick={()=>navigation.discard(leave,discard)}>Discard and continue</Action><Action onClick={navigation.cancel}>Cancel</Action></div></div>}
      {proposal&&<div role="dialog" aria-label="Review source changes" className="space-y-2 rounded-xl border p-3"><h3>Review source changes</h3><SourceDiff from={proposal.from} to={proposal.to}/><Action onClick={()=>safe(()=>{session.edit(proposal.to,proposal.from);selection.select(proposal.id);setProposal(null)})}>Apply changes</Action><Action onClick={()=>setProposal(null)}>Cancel</Action></div>}
      <div className={compact?'space-y-2':styles.container}>
        <div className={compact?'space-y-2':styles.workspace}>
          {!compact&&<MediaShelf canEdit={canInsert} mediaEnabled={props.media} pick={selection.pickAsset} onAsset={a=>safe(()=>addAsset(a))} insert={n=>safe(()=>insert(n))} startDrag={shelf.startDrag}
            onCustom={openCustom}
            onRecord={mediaTarget&&doc.managed?startRecording:undefined} onImage={mediaTarget?openImage:undefined}
            tab={shelfTab} onTabChange={changeShelf} expanded={shelfExpanded} onExpandedChange={setShelfExpanded} reserved={session.reserved} assetSearchRequest={assetSearchRequest}
            historyDisabled={!session.editable&&!session.pinned&&session.isDirty} historyPanel={<Suspense fallback={pending}><History session={session} allowView={props.surface==='page'||!!props.onViewVersion} onCopy={openCopy} onReload={()=>session.pinned?latest():reload()} onView={v=>guarded(()=>props.onViewVersion?props.onViewVersion(v):router.push(`/canvas/${props.canvasId}?version=${v}`))} onLatest={()=>guarded(latest)}/></Suspense>}/>}
          <Tabs ref={fullscreen.viewer} data-fullscreen={fullscreen.active||undefined} value={mode} onValueChange={changeEditorTab}
            {...(fullscreen.active?{role:'dialog','aria-modal':true,'aria-label':'Fullscreen Canvas',tabIndex:-1}:{})}
            className={compact?"min-w-0 space-y-2":styles.viewerPane}>
            {compact?layerPicker:fullscreen.active?<div className={styles.exitFullscreen}>
              <IconAction label="Exit fullscreen" title="Exit fullscreen (Esc)" onClick={fullscreen.exit}><X size={18}/></IconAction>
            </div>:<div inert={session.reserved}><EditorViewBar mode={mode} onChange={changeEditorTab}
              settings={<>
                <CanvasSettingsControl doc={doc} session={session} blocked={session.reserved||!!leave||!!proposal}/>
                {mode!=='source'&&<IconAction ref={fullscreen.trigger} label="Enter fullscreen" disabled={!!leave||!!proposal} onClick={()=>safe(()=>{session.commitBuffer();void fullscreen.enter()})}><Maximize size={18} strokeWidth={1.5}/></IconAction>}
              </>}>{editActions}</EditorViewBar></div>}
            <TabsContent value={mode} {...(compact||fullscreen.active?{role:'presentation',tabIndex:-1,'aria-labelledby':undefined}:{})} className={compact?'space-y-2':styles.viewPanel}>
              {mode==='source'?<Suspense fallback={pending}><Source session={session} doc={doc} report={report} propose={(to,id)=>setProposal({from:doc.source,to,id})}/></Suspense>:
               <CanvasStage doc={doc} session={session} layer={selected} nestedSelection={selection.nestedSelection} compact={compact} mode={mode} clock={clock} patch={patch} onPoseEdit={poseEdit.requestPose} onSelect={(id,el)=>safe(()=>selection.select(id,el))} onShelfDrop={drop} dragging={shelf.dragging} report={report}
                 fullscreen={fullscreen.active} onTogglePlayback={pageTimeline?()=>{if(spaceShortcut)clock.togglePlayback()}:undefined}/>}
              {!compact&&doc.managed&&<ViewerTransport doc={doc} clock={clock} spaceShortcut={spaceShortcut}/>}
              {!selection.valid&&<p role="alert" className="text-sm">Selection no longer resolves. Choose an object again or clear the selection.</p>}
              {!fullscreen.active&&selection.element&&selection.valid&&<p className="text-xs">Nested element selected. Use Source for an exact edit, or <Action onClick={()=>selection.select(selection.primary!.id)}>Select parent layer</Action>.</p>}
              {!fullscreen.active&&selection.ids.length>1&&<p className="text-xs">{selection.ids.length} layers selected. Select one layer to change its properties.</p>}
              {compact&&inspectorFields}
            </TabsContent>
          </Tabs>
        </div>
      </div>
      {!compact&&doc.managed&&<Suspense fallback={pending}><Timeline doc={doc} clock={clock} ids={selection.ids} canvasId={session.snapshot.id} version={state.version}
        select={(id,extend)=>safe(()=>selection.select(id,undefined,extend))} patch={patch} report={report} editable={canEdit} dragging={shelf.dragging} onShelfDrop={(token,inMs)=>drop(token,{inMs})}
        onReorder={(id,target,pos)=>safe(()=>{
          const next=reorderCanvasLayerRelative(doc,id,target,pos)
          if(next!==doc.source){session.edit(next,doc.source);selection.select(id)}
        })}
        actions={<>
          {clipTransfer.canPaste&&<IconAction label="Paste clip" tooltipLabel="Paste clip at playhead" onClick={()=>safe(clipTransfer.paste)}><ClipboardList size={16}/></IconAction>}
          {selected&&<TrackActions layer={selected} canEdit={canEdit&&selected.editable} clock={clock}
            onSplit={canInsert?()=>safe(clipTransfer.split):undefined} onCopy={clipTransfer.canCopy?()=>safe(clipTransfer.copy):undefined}
            inspect={<IconAction ref={inspectorTrigger} label={panelOpen?'Hide inspector':'Inspect layer'} aria-controls={panelOpen?inspectorId:undefined} aria-expanded={panelOpen} onClick={()=>{
              if(mode!=='design')changeView('design',()=>setInspector(true))
              else if(panelOpen)closeInspector()
              else setInspector(true)
            }}>{panelOpen?<PanelRightClose size={16}/>:<PanelRightOpen size={16}/>}</IconAction>}
            patch={p=>safe(()=>patch(selected.id,p))} operate={op=>safe(()=>operate(op))}/>}
        </>}/></Suspense>}
      {!!doc.diagnostics.length&&<details><summary className="cursor-pointer text-xs font-medium">Document notes ({doc.diagnostics.length})</summary><ul className="list-inside list-disc text-xs text-muted-foreground">{doc.diagnostics.slice(0,12).map((d,i)=><li key={i}>{d}</li>)}</ul></details>}
    </div>
    {recordingOpen&&recording&&mediaTarget&&<Suspense fallback={pending}>
      <RecordMedia kind={recording.kind} target={mediaTarget} onInsert={insertRecording} onClose={()=>setRecording(null)}/>
    </Suspense>}
    {customOpen&&custom&&<CustomFragmentDialog canEdit={canInsert} onClose={()=>setCustom(null)}
      restoreFocus={()=>studioRef.current?.querySelector<HTMLButtonElement>(`button[aria-label="${customFragmentLabel}"]`)?.focus({preventScroll:true})}
      onInsert={layer=>{
        if(!canInsert||!session.editable)throw new Error('This Canvas is no longer editable.')
        session.commitBuffer()
        insert({...layer,...custom.place},parseCanvasDocument(session.getState().source))
      }}/>}
    {imageOpen&&image&&mediaTarget&&<InsertImageDialog target={mediaTarget} canEdit={canInsert} onClose={()=>setImage(null)}
      restoreFocus={()=>studioRef.current?.querySelector<HTMLButtonElement>(`button[aria-label="${addImageLabel}"]`)?.focus({preventScroll:true})}
      onInsert={({asset,width,height})=>{
        if(!canInsert||!session.editable)throw new Error('This Canvas is no longer editable.')
        insertImage(asset,image.place,{width,height})
      }}/>}
    {panelOpen&&inspectLayer&&<aside id={inspectorId} className={styles.properties} aria-label="Properties" onKeyDown={e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.stopPropagation();closeInspector()}}}>
      <header><strong>Inspector</strong><Button ref={closeControl} type="button" variant="ghost" size="icon" className="!h-8 !w-8" aria-label="Close inspector" title="Close inspector" onClick={closeInspector}><PanelRightClose size={16} strokeWidth={1.5}/></Button></header>
      {inspectorFields}
        {props.media&&['audio','video'].includes(inspectLayer.kind)&&!Object.hasOwn(inspectLayer.attrs,'data-workspace-video')&&
          (state.status==='saved'&&!state.buffered?<CanvasMediaSlot key={`${inspectLayer.id}:${state.version}`} canvasId={props.canvasId} version={state.version} layerId={inspectLayer.id} onSeek={ms=>{if(session.live&&!session.isDirty&&Number.isInteger(ms)&&ms>=0&&ms<=doc.durationMs)clock.seek(ms)}}/>:<p className="text-xs text-muted-foreground">Save this revision to inspect its media references.</p>)}
    </aside>}
    {poseEdit.pending&&selected&&<PoseKeyframeDialog name={selected.name} time={poseEdit.pending.time} replacesKeys={!!poseEdit.pending.wholeClip.keys}
      restoreFocus={()=>{const origin=poseEdit.pending?.focus;(origin?.isConnected?origin:studioRef.current)?.focus({preventScroll:true})}}
      cancel={poseEdit.dismiss} choose={poseEdit.apply}/>}
  </div>
})