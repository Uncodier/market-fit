"use client"

import { useEffect, useMemo, useRef, useState } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { Button } from '@/app/components/ui/button'
import { AssetSearchInput } from './editor/AssetSearchInput'
import { AssetUploadButton } from './editor/AssetUploadButton'
import { uploadTypes, type CanvasBinAsset } from '@/lib/canvas/source-formats'
import { ShelfGrid, ShelfTile } from './editor/ShelfTiles'
import { binAsset, catalogPage, catalogRoot, type CatalogAsset, type CatalogPage } from './editor/asset-catalog'
import { LibraryPoster } from './editor/LibraryPoster'
import type { ShelfDragStart } from './editor/shelf-drag'

export type { CanvasBinAsset }

export function CanvasMediaBin({onSelect,onInsert,onFont,startDrag,mediaEnabled=false,canEdit=true}: {
  onSelect?:(asset:CanvasBinAsset)=>void; onInsert:(asset:CanvasBinAsset)=>void; onFont?:(asset:CanvasBinAsset)=>void; startDrag:ShelfDragStart; mediaEnabled?:boolean; canEdit?:boolean
}) {
  const scope=useWorkspaceAccessSnapshot()
  const actor=scope?.actor,site=scope?.siteId
  const [query,setQuery]=useState(''), [after,setAfter]=useState<string|null>(null), [attempt,retry]=useState(0)
  const target=useMemo(()=>({actor,site,query,after,attempt}),[actor,site,query,after,attempt])
  const [result,setResult]=useState<{target:typeof target;page?:CatalogPage;message?:string}|null>(null)
  const current=result?.target===target ? result : null
  const [selected,setSelected]=useState<string|null>(null),[uploaded,setUploaded]=useState<CatalogAsset|null>(null)
  const [uploading,setUploading]=useState(false),[notice,setNotice]=useState('')
  const mounted=useRef(true)
  const [pendingUpload,setPendingUpload]=useState<{file:File;key:string}|null>(null)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  useEffect(()=>{
    if(!actor || !site)return
    const abort=new AbortController()
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({query});if(after)params.set('after',after)
      void fetch(`${catalogRoot}?${params}`,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:abort.signal,
        headers:{'X-Canvas-Expected-Site':site,'X-Canvas-Expected-Actor':actor}}).then(async r=>{
        if(!r.ok)throw Error(r.status===401||r.status===403?'Asset library access denied.':'Asset library unavailable.')
        const page=catalogPage.parse(await r.json());if(!abort.signal.aborted)setResult({target,page})
      }).catch((e:unknown)=>{if(!abort.signal.aborted)setResult({target,message:e instanceof Error && e.message==='Asset library access denied.'?e.message:'Asset library unavailable.'})})
    },query?200:0)
    return()=>{clearTimeout(timer);abort.abort()}
  },[actor,site,after,query,target])
  function pick(asset:CatalogAsset){setSelected(asset.id);onSelect?.(asset)}
  function insert(asset:CatalogAsset){if(canEdit&&asset.insertable){pick(asset);if(asset.kind==='font'&&onFont)onFont(asset);else onInsert(asset)}}
  async function upload(file:File) {
    if(!actor||!site||!canEdit||uploading||!current?.page?.can_upload)return
    if(file.size===0||file.size>104857600){setNotice('Choose a non-empty file of at most 100 MiB.');return}
    const key=pendingUpload?.file===file?pendingUpload.key:crypto.randomUUID(); setPendingUpload({file,key})
    setUploading(true);setNotice('')
    try{
      const res=await fetch(catalogRoot,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',body:file,
        headers:{'Content-Type':file.type||'application/octet-stream','X-Canvas-Filename':encodeURIComponent(file.name),'Idempotency-Key':key,'X-Canvas-Expected-Site':site,'X-Canvas-Expected-Actor':actor},signal:AbortSignal.timeout(120000)})
      if(!res.ok)throw Error('Upload unavailable')
      const asset={...binAsset.parse(await res.json()),insertable:true,preview:null};if(!mounted.current)return
      setPendingUpload(null);setUploaded(asset);pick(asset);setQuery('');setAfter(null);retry(v=>v+1);setNotice('File uploaded. Insert it at the playhead when ready.')
    }catch{if(mounted.current)setNotice('Could not confirm the upload. Retry the same file without creating another asset.')}finally{if(mounted.current)setUploading(false)}
  }
  // A just-confirmed upload may sort outside page one; keep it available until the next search/page.
  const items=current?.page?.items??[]
  const shown=current?.page&&uploaded&&!after&&!query&&!items.some(a=>a.id===uploaded.id)?[uploaded,...items]:items
  const chosen=shown.find(a=>a.id===selected)
  function changePage(cursor:string|null){setUploaded(null);setSelected(null);setAfter(cursor)}
  return <section aria-label="Asset library" className="flex min-h-0 flex-col gap-2">
    <header className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Workspace library</h3>
        {canEdit&&current?.page&&<AssetUploadButton available={current.page.can_upload} accept={uploadTypes} busy={uploading} onFile={file=>void upload(file)}/>}
      </div>
      <AssetSearchInput type="search" value={query} onChange={e=>{changePage(null);setQuery(e.target.value)}}/>
    </header>
    {current?.message ? <p role="alert" className="text-xs text-muted-foreground">{current.message} <Button size="sm" variant="ghost" onClick={()=>retry(v=>v+1)}>Retry</Button></p> : !current?.page ? <p role="status" className="text-xs text-muted-foreground">Loading assets…</p> : <>
      {canEdit&&shown.length>0&&<p className="text-xs text-muted-foreground">Select a file, or drag a Canvas-ready tile to the viewer or timeline.</p>}
      {chosen&&!chosen.insertable&&<p role="status" className="rounded border p-2 text-xs text-muted-foreground">This library item is not a verified Canvas source. {current.page.can_upload&&canEdit?'Upload a private copy to insert it.':'A verified private copy is required to insert it.'}</p>}
      {canEdit&&chosen?.insertable&&<div className="flex flex-wrap items-center gap-2 rounded border p-1.5"><span className="min-w-0 flex-1 truncate text-xs" title={chosen.name}>{chosen.name}</span><Button size="sm" variant="outline" onClick={()=>insert(chosen)}>{chosen.kind==='font'?'Apply font':'Insert at playhead'}</Button></div>}
      <ShelfGrid>{shown.map(asset=><ShelfTile key={asset.id} name={asset.name} kind={asset.kind} detail={asset.insertable?'Canvas-ready':'Library only'}
        selected={selected===asset.id} onClick={()=>pick(asset)} onDoubleClick={()=>insert(asset)}
        onDragStart={canEdit&&asset.insertable?e=>{pick(asset);startDrag(e,{type:'asset',asset})}:undefined}>
        {actor&&site&&<LibraryPoster asset={asset} actor={actor} site={site}/>}
      </ShelfTile>)}</ShelfGrid>
      {!shown.length&&<p className="text-xs text-muted-foreground">{query?'No matching assets.':'No assets in this workspace library yet.'}</p>}
      {(after||current.page.next)&&<div className="flex flex-wrap gap-1">{after&&<Button size="sm" variant="ghost" onClick={()=>changePage(null)}>First</Button>}{current.page.next&&<Button size="sm" variant="ghost" onClick={()=>changePage(current.page!.next)}>More assets</Button>}</div>}
      {canEdit&&current.page.can_upload&&pendingUpload&&!uploading&&<Button size="sm" variant="ghost" onClick={()=>void upload(pendingUpload.file)}>Retry upload</Button>}
      {canEdit&&mediaEnabled&&<p className="text-xs text-muted-foreground">Saving a new audio or video attachment can start private media analysis under workspace policy.</p>}
    </>}
    {(uploading||notice)&&<p role="status" className="text-xs text-muted-foreground">{uploading?'Uploading…':notice}</p>}
  </section>
}