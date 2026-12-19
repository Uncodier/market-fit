import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CanvasBinAsset } from '../CanvasMediaBin'
import type { CanvasDocument, CanvasElement } from '@/lib/canvas/model-types'
import { parseScreenContextHint, type ScreenObjectRef } from '@/lib/canvas/screen-context'
import type { CanvasEditorProps, CanvasEditorSelection } from './editor-contract'
import type { CanvasDraftSession } from './draft-session'
import type { CanvasClock } from './clock'
export type ViewMode='source'|'preview'|'design'
type Pick={refs:ScreenObjectRef[];rangeSource?:string;asset?:CanvasBinAsset}
const none:Pick={refs:[]}

export function useEditorSelection(session:CanvasDraftSession, doc:CanvasDocument, clock:CanvasClock, mode:ViewMode, props:CanvasEditorProps) {
  const [picked,setPicked]=useState<Pick>(none)
  const frozen=useRef(new WeakMap<CanvasEditorSelection,{fingerprint:string;generation:number}>())
  const notify=useRef(props.onSelectionChange); useEffect(()=>{notify.current=props.onSelectionChange},[props.onSelectionChange])
  const clear=useCallback(()=>setPicked(none),[])
  function select(id:string,element?:CanvasElement,extend=false) {
    session.commitBuffer()
    const ref:ScreenObjectRef = !element ? {kind:'layer',id} : element.id ? {kind:'element',layer_id:id,id:element.id} : {kind:'element',layer_id:id,source_range:{...element.range}}
    if(!extend){setPicked({refs:[ref],rangeSource:element&&!element.id?doc.source:undefined});return}
    const refs=picked.refs.filter(r=>r.kind==='layer'), present=refs.some(r=>r.id===id)
    if(!present && refs.length>=16)throw new Error('Select at most 16 objects.')
    setPicked({refs:present?refs.filter(r=>r.id!==id):[ref,...refs]})
  }
  const ids=picked.refs.flatMap(r=>r.kind==='layer'?[r.id]:r.kind==='element'?[r.layer_id]:[])
  const primary=doc.layers.find(l=>l.id===ids[0])
  const valid=useMemo(()=>picked.refs.every(r=>{
    if(r.kind==='asset')return picked.asset?.id===r.id
    const id=r.kind==='layer'?r.id:r.layer_id, matches=doc.layers.filter(l=>l.id===id)
    if(matches.length!==1 || !id)return false
    return r.kind==='layer'||matches[0].elements.some(el=>'source_range' in r ? picked.rangeSource===doc.source&&el.range.start===r.source_range.start&&el.range.end===r.source_range.end : el.id===r.id)
  }),[doc,picked])
  const ref=picked.refs[0]
  const elementIndex=valid&&ref?.kind==='element'&&primary ? primary.elements.findIndex(el=>
    'source_range' in ref ? el.range.start===ref.source_range.start&&el.range.end===ref.source_range.end : el.id===ref.id) : -1
  const nestedSelection=elementIndex>=0&&primary ? {layer:doc.layers.indexOf(primary),element:elementIndex} : undefined
  const label=picked.asset?.name??(ids.length>1?`${ids.length} layers`:picked.refs[0]?.kind==='element'?`${primary?.name??'Layer'} · element`:primary?.name??null)
  const version=session.getState().version
  const available=session.getState().status!=='denied' && !session.snapshot.archived_at
  const get=useCallback(():CanvasEditorSelection|null=>{
    if(!available || !session.live || !valid || session.getState().source!==doc.source)return null
    try{
      const hint=parseScreenContextHint({schema_version:1,screen_key:props.surface==='page'?'canvases':'contentCreator',resource:{kind:'canvas',id:props.canvasId,version},selection:picked.refs,view:{mode,playhead_ms:doc.managed?clock.get().time:0}})
      const selection={hint,label,readOnly:session.pinned || !session.snapshot.permissions.edit};frozen.current.set(selection,{fingerprint:JSON.stringify(hint),generation:session.getState().generation});return selection
    }catch{return null}
  },[session,available,valid,version,mode,clock,doc,props.surface,props.canvasId,label,picked.refs])
  useEffect(()=>{
    let previous=-1
    const publish=()=>{const {playing,time}=clock.get();if(!playing&&time!==previous){previous=time;notify.current?.(get())}}
    notify.current?.(get());previous=clock.get().time;return clock.subscribe(publish)
  },[clock,get])
  useEffect(()=>()=>{notify.current?.(null)},[])
  async function flushSelection(selection:CanvasEditorSelection) {
    const proof=frozen.current.get(selection)
    if(!proof||!session.live||session.getState().generation!==proof.generation||proof.fingerprint!==JSON.stringify(selection.hint))throw new Error('Selection expired. Select the object again.')
    session.commitBuffer()
    const committed=session.getState()
    if(selection.hint.selection.some(r=>r.kind==='element'&&'source_range'in r)&&committed.generation!==proof.generation)throw new Error('Source changed. Select the element again.')
    const receipt=await session.flush(true)
    if(!session.live||session.getState().generation!==committed.generation)throw new Error('Draft changed during save. Select the object again.')
    // Stable IDs must still be present after a pending Source-field commit, never silently promote a missing selection to its parent.
    if(selection.hint.selection.length && committed.generation!==proof.generation){
      const {resolveCanvasSelection}=await import('@/lib/canvas/resolve-selection')
      if(!session.live||session.getState().generation!==committed.generation)throw new Error('Editor changed.')
      resolveCanvasSelection(selection.hint,committed.source,doc.managed?doc.durationMs:null)
    }
    const saved = {...selection,hint:{...selection.hint,resource:{kind:'canvas' as const,id:receipt.canvas_id,version:receipt.version}}}
    if (props.surface !== 'page' || saved.readOnly || !committed.source.includes('data-workspace-video')) return saved
    const { parseCanvasDocument } = await import('@/lib/canvas/source-index')
    const { workspaceVideoReferences } = await import('@/lib/canvas/workspace-video-references')
    const current = parseCanvasDocument(committed.source), refs = saved.hint.selection
    const candidates = current.layers.filter(l => l.kind === 'video' && !l.hidden && (!refs.length ||
      (refs.length === 1 && refs[0].kind !== 'asset' && (refs[0].kind === 'layer' ? refs[0].id : refs[0].layer_id) === l.id)))
    const clip = candidates[0]
    if (candidates.length !== 1 || !workspaceVideoReferences(current).some(ref => ref.layer === clip.id)) return saved
    const duration = clip.outMs - clip.inMs
    if (duration > 120000) return saved
    return {...saved,video:{layer:clip.id,name:clip.name.slice(0,96),duration}}
  }
  return {ids,primary,element:ref?.kind==='element',nestedSelection,select,asset:picked.asset,pickAsset:(asset:CanvasBinAsset)=>setPicked({asset,refs:[{kind:'asset',id:asset.id}]}),clear,get,valid,flushSelection}
}