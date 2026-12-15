import { useCallback, useEffect, useRef, useState } from 'react'
import { Input } from '@/app/components/ui/input'
import { matchesCommand,type CanvasSnapshot,type CanvasVersion,type CanvasCommand,type CanvasReceipt } from '@/lib/canvas/contracts'
import { CanvasApiError, CanvasUnknownOutcomeError } from '@/lib/canvas/transport'
import { Action } from './controls'
import { accessLost, type CanvasDraftSession } from './draft-session'
import { SourceDiff } from './SourceDiff'
import { CanvasVersionsTable } from './CanvasVersionsTable'

type Job={id:string;cmd:CanvasCommand;kind:'restore'|'copy'|'draft-copy'|'apply-copy'}
interface Props {session:CanvasDraftSession;onView:(v:number)=>void;onLatest:()=>void;onCopy:(r:CanvasReceipt)=>void;onReload:()=>void;allowView:boolean}
export function CanvasHistory({session,onView,onLatest,onReload,onCopy,allowView}:Props) {
  const snap=session.snapshot,api=session.api,state=session.getState()
  const [list,setList]=useState<{key:string;items:CanvasVersion[];next:string|null}>(),[after,page]=useState<string|undefined>()
  const [which,choose]=useState<number|'latest'>(session.pinned?snap.version:'latest'),[read,setRead]=useState<{key:string;target:CanvasSnapshot}>()
  const [attempt,retry]=useState(0),[title,setTitle]=useState(`${snap.title} (copy)`),[error,setError]=useState('')
  const [pending,setPending]=useState<string|null>(null),[busy,setBusy]=useState(false),[copy,setCopy]=useState<CanvasReceipt|null>(null)
  const lock=useRef(false), active=useRef(true),job=useRef<Job|null>(null)
  const isLive=()=>active.current&&session.live
  useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
  const failure=useCallback((e:unknown)=>{ if(!active.current||!session.live)return;if(accessLost(e)){session.deny();return}setError(e instanceof CanvasApiError?e.message:'Unable to complete this operation. Your draft has not been replaced.') },[session])
  const listKey=`${after}:${attempt}:${state.version}`,readKey=`${which}:${attempt}:${state.version}`
  const versions=list?.key===listKey?list.items:[], next=list?.key===listKey?list.next:null, target=read?.key===readKey?read.target:null
  useEffect(()=>{
    const c=new AbortController()
    void api.listCanvasVersions(snap.id,{limit:20,cursor:after},c.signal).then(page=>{if(!c.signal.aborted)setList({key:listKey,items:page.items,next:page.next_cursor})},e=>{if(!c.signal.aborted)failure(e)})
    return()=>c.abort()
  },[api,snap.id,after,listKey,failure])
  useEffect(()=>{
    const c=new AbortController()
    void api.getCanvas(snap.id,which==='latest'?undefined:which,c.signal).then(result=>{if(!c.signal.aborted){setRead({key:readKey,target:result});if(result.head_version>state.version)session.markConflict(result.head_version)}},e=>{if(!c.signal.aborted)failure(e)})
    return()=>c.abort()
  },[api,snap.id,which,readKey,failure,state.version,session])
  function done(task:Job,r:CanvasReceipt) {
    session.release();if(!isLive())return
    if(task.kind==='restore'){session.discard();onReload();return}
    if(task.kind==='draft-copy'){setCopy(r);setError('');return}
    session.discard();onCopy(r)
  }
  async function perform(task:Job,check=false) {
    if(lock.current||!session.live)return
    lock.current=true;setBusy(true);setError('')
    const key=check?pending!:api.newCanvasOperationId()
    let reserved=check
    try{
      if(!check){session.reserve();reserved=true;session.operations?.begin(key)}
      job.current=task
      const r=check?await api.getCanvasOperation(key):await api.commandCanvas(task.id,task.cmd,key)
      if(!r||!matchesCommand(r,task.cmd,task.id))throw new CanvasUnknownOutcomeError(key)
      session.operations?.clear(key);if(!isLive())return
      job.current=null;setPending(null);done(task,r)
    }catch(e){
      if(!isLive())return
      if(e instanceof CanvasUnknownOutcomeError || check && !(e instanceof CanvasApiError&&e.status<500)) {
        setPending(key);setError('The operation is unconfirmed. Check the same operation; do not start another copy or restore.')
      }else{session.operations?.clear(key);if(reserved)session.release();setPending(null);job.current=null;failure(e)}
    }finally{lock.current=false;if(isLive())setBusy(false)}
  }
  const blocked=!!pending||busy
  const draftCopy=state.status==='conflict'&&session.hasSourceEdits
  return <section aria-label="Version history" className="min-w-0 space-y-3">
    <h3 className="font-semibold">Revision history</h3>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {pending&&<Action disabled={busy} onClick={()=>job.current&&void perform(job.current,true)}>Check operation status</Action>}
    <fieldset disabled={blocked} className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-1"><Action onClick={()=>{choose('latest');retry(n=>n+1)}}>Compare latest</Action>{after&&<Action onClick={()=>page(undefined)}>First page</Action>}{next&&<Action onClick={()=>page(next)}>Older revisions</Action>}</div>
      <CanvasVersionsTable versions={versions} selected={which} loading={list?.key!==listKey&&!error} onSelect={choose}/>
      {target&&<><p className="text-sm font-medium">Comparing saved v{target.version} → current draft</p><SourceDiff from={target.html} to={state.source}/>
        <div className="flex flex-wrap gap-1">
          {allowView&&<Action onClick={()=>onView(target.version)}>View immutable v{target.version}</Action>}
          {session.pinned&&!target.archived_at&&<Action onClick={onLatest}>Edit latest</Action>}
          {target.permissions.restore&&!target.archived_at&&target.version<target.head_version&&<Action onClick={()=>{
            if(!window.confirm(`Restore v${target.version} as a new head? Any local draft will be replaced only after a confirmed save.`))return
            void perform({id:snap.id,kind:'restore',cmd:{action:'restore_version',version:target.version,expected_version:target.head_version}})
          }}>Restore as new version</Action>}
          {state.status==='conflict'&&<Action onClick={()=>{if(window.confirm('Discard this draft and load the latest revision?') && session.discard())onReload()}}>Discard and reload</Action>}
        </div>
        {target.permissions.create&&<div className="space-y-1"><Input aria-label="Copy title" maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} />
          <Action disabled={!title.trim()} onClick={()=>{if(session.isDirty&&!window.confirm(`Copy saved v${target.version}, not your local changes?`))return;void perform({id:snap.id,kind:'copy',cmd:{action:'clone_version',version:target.version,title:title.trim()}})}}>Make a copy of v{target.version}</Action>
          {draftCopy&&!copy&&<Action disabled={!title.trim()} onClick={()=>void perform({id:snap.id,kind:'draft-copy',cmd:{action:'clone_version',version:state.version,title:title.trim()}})}>Clone draft base v{state.version}</Action>}
          {copy&&<Action onClick={()=>void perform({id:copy.canvas_id,kind:'apply-copy',cmd:{action:'replace',expected_version:copy.version,html:state.source}})}>Apply draft to new copy</Action>}
        </div>}
      </>}
    </fieldset>
  </section>
}