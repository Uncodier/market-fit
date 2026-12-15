'use client'
import {useEffect,useMemo,useState} from 'react'
import {useWorkspaceAccessSnapshot} from '@/app/context/WorkspaceAccessSnapshot'
import {getCanvasMediaReferences,readCanvasFrame,type ClipScope} from '@/lib/canvas/media/transport'
import type {ReferencePage} from '@/lib/canvas/media/contracts'
import {Button} from '@/app/components/ui/button'
import type {CanvasMediaSlotProps} from './editor/CanvasMediaSlot'

function Evidence({scope,onSeek}:{scope:ClipScope;onSeek:(ms:number)=>void}){
  const [page,setPage]=useState<ReferencePage|null>(null),[cursor,setCursor]=useState<string>(),[refresh,setRefresh]=useState(0),[error,setError]=useState(false)
  const [frame,setFrame]=useState<string|null>(null),[preview,setPreview]=useState<string|null>(null),[frameError,setFrameError]=useState(false)
  useEffect(()=>{const ctrl=new AbortController();setPage(null);setError(false);setFrame(null)
    getCanvasMediaReferences(scope,{cursor},ctrl.signal).then(p=>{if(!ctrl.signal.aborted)setPage(p)},()=>{if(!ctrl.signal.aborted)setError(true)})
    return ()=>ctrl.abort()
  },[scope,cursor,refresh])
  useEffect(()=>{setPreview(null);setFrameError(false);if(!frame)return;const ctrl=new AbortController();let url:string|undefined
    readCanvasFrame(scope,frame,ctrl.signal).then(blob=>{if(!ctrl.signal.aborted){url=URL.createObjectURL(blob);setPreview(url)}},()=>{if(!ctrl.signal.aborted)setFrameError(true)})
    return ()=>{ctrl.abort();if(url)URL.revokeObjectURL(url)}
  },[scope,frame])
  return <section aria-label="Media references" className="space-y-2 rounded-lg border p-2 text-xs"><h4>Media references</h4>
    <p aria-live="polite">{error?'References unavailable.':!page?'Loading references…':`${page.status}${page.reason?' · '+page.reason.replaceAll('_',' '):''}`}</p>
    {page?.coverage.map(r=><p key={r.from_ms}>Audio coverage: {r.from_ms}–{r.to_ms} ms on the timeline.</p>)}
    {page?.items.map(r=><div key={r.id} className="border-t pt-1"><Button size="sm" variant="ghost" onClick={()=>onSeek(r.timeline_from_ms)}>
      {r.kind==='frame'?'Approximate frame':r.kind==='topic'?'Topic keywords':'Speech window'} · {(r.timeline_from_ms/1000).toFixed(2)} s</Button>
      {'text' in r?<p className="break-words">{r.text}</p>:<Button size="sm" variant="outline" onClick={()=>setFrame(r.id)}>View sample</Button>}
      {'window_from_ms' in r&&<p>Source window: {r.window_from_ms}–{r.window_to_ms} ms (not word timing).</p>}</div>)}
    {frame&&preview&&<img src={preview} alt="Private sample at approximate source seek time" className="max-h-40 object-contain"/>}
    {frameError&&<p>Sample unavailable.</p>}
    {page?.next_cursor&&<Button size="sm" variant="outline" onClick={()=>setCursor(page.next_cursor!)}>Next references</Button>}
    <Button size="sm" variant="ghost" onClick={()=>{setCursor(undefined);setRefresh(v=>v+1)}}>Refresh references</Button>
  </section>
}
export function CanvasMediaReferences({canvasId,version,layerId,onSeek}:CanvasMediaSlotProps){
  const ws=useWorkspaceAccessSnapshot(),actorId=ws?.actor,siteId=ws?.siteId
  const scope=useMemo(()=>actorId&&siteId?{actorId,siteId,canvasId,version,layerId}:null,[actorId,siteId,canvasId,version,layerId])
  return scope?<Evidence key={JSON.stringify(scope)} scope={scope} onSeek={onSeek}/>:<p>References unavailable.</p>
}