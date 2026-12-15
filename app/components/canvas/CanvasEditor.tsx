'use client'

import { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'
import { CanvasApiError, type CanvasSnapshot, type CanvasTransport } from '@/lib/canvas/transport'
import { Skeleton } from '@/app/components/ui/skeleton'
import { CanvasEditorSkeleton } from './editor/CanvasEditorSkeleton'
import { Action } from './editor/controls'
import { CanvasDraftSession } from './editor/draft-session'
import { CanvasOperationSlot } from './editor/operation-slot'
import { EditorWorkspace } from './editor/EditorWorkspace'
import { useIsolatedCanvasAdapter } from './editor/isolated-adapter'
import type { CanvasEditorHandle, CanvasEditorProps } from './editor/editor-contract'
export type { CanvasEditorHandle, CanvasEditorProps, CanvasEditorSelection } from './editor/editor-contract'

const Loaded=forwardRef<CanvasEditorHandle,CanvasEditorProps&{api:CanvasTransport;snapshot:CanvasSnapshot;operations:CanvasOperationSlot;reload:()=>void;media:boolean}>(function Loaded(props,ref){
  const {api}=props, callback=useRef(props.onSaved);callback.current=props.onSaved
  const session=useMemo(()=>new CanvasDraftSession(api,props.snapshot,props.version!==undefined,r=>callback.current?.(r),props.operations),[api,props.snapshot,props.version,props.operations])
  // Activate before the child publishes its selection, including Strict Mode effect replay.
  useLayoutEffect(()=>{session.activate();return()=>session.dispose()},[session])
  return <EditorWorkspace {...props} session={session} ref={ref}/>
})
const Load=forwardRef<CanvasEditorHandle,CanvasEditorProps&{api:CanvasTransport;scopeKey:string;media:boolean}>(function Load(props,ref){
  const {api}=props,[epoch,retry]=useState(0),[result,set]=useState<{epoch:number;snap?:CanvasSnapshot;error?:string}>()
  const operations=useMemo(()=>new CanvasOperationSlot(`canvas:editor:operation:${props.scopeKey}:${props.canvasId}`),[props.scopeKey,props.canvasId])
  const expected = useRef(props.initialHeadVersion)
  expected.current = props.initialHeadVersion
  useEffect(()=>{
    const c=new AbortController()
    void (async()=>{await operations.recover(api,c.signal);if(c.signal.aborted)return;const snap=await api.getCanvas(props.canvasId,props.version,c.signal)
      if(c.signal.aborted)return
      if(props.surface==='embedded' && (snap.archived_at || (props.version===undefined && expected.current!==undefined && snap.head_version!==expected.current))) {
        set({epoch,error:'The bound Canvas changed or was archived. Re-select it before editing.'}); return
      }
      set({epoch,snap})})().catch(e=>{
      if(!c.signal.aborted)set({epoch,error:e instanceof CanvasApiError ? e.message : operations.read()?'A prior save is unconfirmed. Check its status before continuing.':'Canvas unavailable.'})
    });return()=>c.abort()
  },[api,props.canvasId,props.version,props.surface,epoch,operations])
  if(result?.epoch!==epoch)return props.surface==='page'?<CanvasEditorSkeleton/>:<Skeleton aria-label="Loading Canvas editor" className="min-h-48 w-full rounded-xl"/>
  if(!result.snap)return <div className="space-y-2 rounded-xl border p-4" role="alert"><h3>Canvas unavailable</h3><p className="text-sm">{result.error}</p><Action onClick={()=>retry(n=>n+1)}>Retry</Action>{props.surface==='page'&&props.onClose&&<Action onClick={props.onClose}>Back to Canvas</Action>}</div>
  return <Loaded key={epoch} {...props} ref={ref} snapshot={result.snap} operations={operations} reload={()=>retry(n=>n+1)}/>
})

/** A stable target key retires protected state before a new identity can paint. Detail is deliberately not a key. */
const LiveEditor=forwardRef<CanvasEditorHandle,CanvasEditorProps>(function LiveEditor(props,ref){
  const scope=useWorkspaceAccessSnapshot(),features=useCanvasFeatures(),api=useCanvasTransport()
  if(!features.editor||!scope?.actor||!scope.siteId)return <p role="status" className="p-3 text-sm">{features.loading?'Checking Canvas access…':'Canvas unavailable.'}</p>
  const scopeKey=`${scope.actor}:${scope.siteId}`
  return <Load key={`${scopeKey}:${props.canvasId}:${props.version??'head'}`} scopeKey={scopeKey} {...props} ref={ref} api={api} media={features.media}/>
})

export const CanvasEditor=forwardRef<CanvasEditorHandle,CanvasEditorProps>(function CanvasEditor(props,ref){
  const isolated=useIsolatedCanvasAdapter()
  if(!isolated)return <LiveEditor {...props} ref={ref}/>
  const scopeKey=`local-demo:${isolated.siteId}`
  return <Load key={`${scopeKey}:${props.canvasId}:${props.version??'head'}`} scopeKey={scopeKey} {...props} ref={ref} api={isolated.api} media={false}/>
})