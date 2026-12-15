"use client"

import { useEffect, useMemo, useRef, useState } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { Button } from '@/app/components/ui/button'
import { AssetSearchInput } from './editor/AssetSearchInput'
import { AssetShelfSkeleton } from './editor/AssetShelfSkeleton'
import { AssetUploadButton } from './editor/AssetUploadButton'
import { AssetUploadTile, type UploadTileState } from './editor/AssetUploadTile'
import { AssetUploadError, uploadLibraryAsset } from './editor/upload-library-asset'
import type { CanvasBinAsset } from '@/lib/canvas/source-formats'
import { libraryUploadPolicy } from './editor/library-upload-policy'
import { ShelfGrid, ShelfTile } from './editor/ShelfTiles'
import { catalogPage, catalogRoot, shelfId, type CatalogAsset, type CatalogPage } from './editor/asset-catalog'
import { canvasAssetLabel } from '@/lib/canvas/asset-label'
import { LibraryPoster } from './editor/LibraryPoster'
import { ImportLibraryMedia } from './editor/ImportLibraryMedia'
import type { ShelfDragStart } from './editor/shelf-drag'
import styles from './editor/editor-layout.module.css'

export type { CanvasBinAsset }

function uploadFailure(status: number): Extract<UploadTileState, {phase:'failed'}> {
  const message = status===413 ? 'This file is too large for the upload endpoint. Choose a smaller file.'
    : [400,415,422].includes(status) ? 'The file could not be accepted. Choose another file in a supported format.'
    : [401,403].includes(status) ? 'You don’t have permission to upload this file.' : null
  return {phase:'failed', retryable:!message, message:message ?? 'Could not confirm the upload. Retry the same file without creating another asset.'}
}
function libraryOnlyMessage(kind:CatalogAsset['kind'],page:CatalogPage,canEdit:boolean){
  if(!canEdit)return 'This Canvas is read-only.'
  if(kind==='video')return page.can_upload
    ? 'Direct import requires an MP4 or WebM original of at most 16 MiB in approved public workspace storage. To use another source, choose Add asset and upload a compatible file.'
    : 'Importing this video requires permission to add assets.'
  if(!page.can_upload)return 'A verified private copy is required. Importing a library item requires permission to add assets.'
  if(page.video_only)return 'This deployment only supports direct imports of MP4 or WebM videos.'
  if(kind==='image')return 'Direct import requires a static PNG, JPEG, or WebP original of up to 8 MiB in approved public workspace storage. To use another image, choose Add asset and upload a compatible file.'
  return page.workspace_media_only?'This file is not a supported image or video.':'Upload a private copy to insert this library item.'
}

type Props = {
  onSelect?:(asset:CanvasBinAsset)=>void; onInsert:(asset:CanvasBinAsset)=>void; onFont?:(asset:CanvasBinAsset)=>void; startDrag:ShelfDragStart; mediaEnabled?:boolean; canEdit?:boolean
}
export function CanvasMediaBin(props:Props) {
  const scope=useWorkspaceAccessSnapshot()
  const actor=scope?.actor,site=scope?.siteId
  return <ScopedMediaBin key={`${actor}:${site}`} {...props} actor={actor} site={site}/>
}
function ScopedMediaBin({actor,site,onSelect,onInsert,onFont,startDrag,mediaEnabled=false,canEdit=true}:Props & {actor?:string|null;site?:string|null}) {
  // Re-selecting or retrying an original in this shelf must not mint a second private copy.
  const importKeys=useRef(new Map<string,string>())
  const [query,setQuery]=useState(''), [after,setAfter]=useState<string|null>(null), [attempt,retry]=useState(0)
  const [refresh,setRefresh]=useState(0)
  const target=useMemo(()=>({actor,site,query,after,attempt}),[actor,site,query,after,attempt])
  const [result,setResult]=useState<{target:typeof target;page?:CatalogPage;message?:string}|null>(null)
  const current=result?.target===target ? result : null
  const policy=libraryUploadPolicy(current?.page??{})
  const [selected,setSelected]=useState<string|null>(null),[uploaded,setUploaded]=useState<CatalogAsset|null>(null)
  const [notice,setNotice]=useState('')
  const activeUpload=useRef<AbortController|null>(null)
  const [pendingUpload,setPendingUpload]=useState<{file:File;key:string;state:UploadTileState}|null>(null)
  const uploading=!!pendingUpload && pendingUpload.state.phase!=='failed'
  useEffect(()=>()=>{activeUpload.current?.abort();activeUpload.current=null},[])
  useEffect(()=>{
    if(!actor || !site)return
    const abort=new AbortController()
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({query});if(after)params.set('after',after)
      void fetch(`${catalogRoot}?${params}`,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:abort.signal,
        headers:{'X-Canvas-Expected-Site':site,'X-Canvas-Expected-Actor':actor}}).then(async r=>{
        if(!r.ok)throw Error(r.status===401||r.status===403?'Asset library access denied.':'Asset library unavailable.')
        const page=catalogPage.parse(await r.json())
        if(!abort.signal.aborted)setResult({target,page:{...page,items:page.items.map(asset=>({...asset,name:canvasAssetLabel(asset.name,asset.kind)}))}})
      }).catch((e:unknown)=>{if(!abort.signal.aborted)setResult({target,message:e instanceof Error && e.message==='Asset library access denied.'?e.message:'Asset library unavailable.'})})
    },query?200:0)
    return()=>{clearTimeout(timer);abort.abort()}
  },[actor,site,after,query,target,refresh])
  function pick(asset:CatalogAsset){setNotice('');setSelected(shelfId(asset));onSelect?.(asset)}
  function insert(asset:CatalogAsset){if(canEdit&&asset.insertable){pick(asset);if(asset.kind==='font'&&onFont)onFont(asset);else onInsert(asset)}}
  async function upload(file:File, key:string=crypto.randomUUID()) {
    if(!actor||!site||!canEdit||activeUpload.current||!current?.page?.can_upload)return
    const validation = policy.validate(file)
    if(validation){setNotice(validation);return}
    const controller=new AbortController()
    activeUpload.current=controller
    setPendingUpload({file,key,state:{phase:'uploading',percent:0}});setNotice('');setSelected(null)
    try{
      const receipt=await uploadLibraryAsset(file,{actor,site,key,signal:controller.signal,onProgress:percent=>{
        if(controller.signal.aborted)return
        setPendingUpload({file,key,state:percent===100?{phase:'finalizing'}:{phase:'uploading',percent}})
      }})
      if(controller.signal.aborted)return
      const asset={...receipt,name:canvasAssetLabel(receipt.name,receipt.kind),insertable:true,preview:null}
      setPendingUpload(null);setUploaded(asset);pick(asset);setQuery('');setAfter(null);setRefresh(v=>v+1);setNotice('File uploaded.')
    }catch(error){
      if(!controller.signal.aborted)setPendingUpload({file,key,state:uploadFailure(error instanceof AssetUploadError ? error.status : 0)})
    }finally{if(activeUpload.current===controller)activeUpload.current=null}
  }
  // The catalog owns readiness. Only carry over dimensions for the same private bytes.
  const items=(current?.page?.items??[]).filter(a=>a.id!==pendingUpload?.key).map(asset=>{
    if (!uploaded || asset.id!==uploaded.id || !asset.insertable) return asset
    if (uploaded.videoSize && asset.workspaceVideoDigest && asset.workspaceVideoDigest===uploaded.workspaceVideoDigest) return {...asset,videoSize:uploaded.videoSize}
    if (uploaded.imageSize && asset.workspaceImageDigest && asset.workspaceImageDigest===uploaded.workspaceImageDigest) return {...asset,imageSize:uploaded.imageSize}
    return asset
  })
  // Pin new standalone uploads on page one. Imports already have a tile in the current result.
  const shown=uploaded && !uploaded.sourceId && !current?.message && !after && !query
    ? [items.find(a=>a.id===uploaded.id)??uploaded,...items.filter(a=>a.id!==uploaded.id)] : items
  const chosen=shown.find(a=>shelfId(a)===selected)
  const canImport=(a:CatalogAsset): a is CatalogAsset & {kind:'video'|'image'} => !!(canEdit&&current?.page?.can_upload&&!a.insertable&&
    (a.kind==='video'||a.kind==='image'&&!current.page.video_only)&&a.importable)
  function importKey(assetId:string){
    const scopeKey=`${actor}:${site}:${assetId}`
    const key=importKeys.current.get(scopeKey)??crypto.randomUUID()
    importKeys.current.set(scopeKey,key)
    return key
  }
  function imported(original:CatalogAsset,receipt:CanvasBinAsset){
    const asset={...receipt,name:canvasAssetLabel(receipt.name,receipt.kind)}
    const copy={...asset,sourceId:original.id,insertable:true,preview:original.preview}
    setResult(previous=>previous?.target===target && previous.page ? {...previous,page:{...previous.page,
      items:previous.page.items.map(item=>item.id===original.id?copy:item)}} : previous)
    setUploaded(copy);pick(copy);setRefresh(v=>v+1);onInsert(asset)
  }
  function changePage(cursor:string|null){setUploaded(null);setSelected(null);setNotice('');setAfter(cursor)}
  function selectionAction(asset:CatalogAsset,page:CatalogPage){
    if(canEdit&&asset.insertable)return <Button type="button" size="sm" variant="outline" onClick={()=>insert(asset)}>{asset.kind==='font'?'Apply font':'Insert at playhead'}</Button>
    if(actor&&site&&canImport(asset)){
      if(uploading)return <p role="status">Finish the current upload before importing this file.</p>
      return <ImportLibraryMedia key={`${actor}:${site}:${asset.id}`} sourceId={asset.id} kind={asset.kind} actor={actor} site={site}
        operationKey={()=>importKey(asset.id)} onImported={receipt=>imported(asset,receipt)}/>
    }
    return <p role="status" className="text-muted-foreground">{libraryOnlyMessage(asset.kind,page,canEdit)}</p>
  }
  return <section aria-label="Asset library" className="flex min-h-0 min-w-0 flex-1 flex-col">
    <div role="region" aria-label="Browse assets" className={styles.assetBrowser}>
      <header className="grid min-w-0 gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Workspace library</h3>
          {canEdit&&current?.page?.can_upload&&<AssetUploadButton {...policy} busy={uploading} onFile={file=>void upload(file)}/>}
        </div>
        <AssetSearchInput type="search" value={query} onChange={e=>{changePage(null);setQuery(e.target.value)}}/>
      </header>
      {current?.message ? <p role="alert" className="text-xs text-muted-foreground">{current.message} <Button size="sm" variant="ghost" onClick={()=>retry(v=>v+1)}>Retry</Button></p> : !current?.page ? (!pendingUpload&&!shown.length&&<AssetShelfSkeleton/>) : <>
        {canEdit&&!current.page.can_upload&&<p className="text-xs text-muted-foreground">{current.page.upload_block==='uploads_disabled'
          ? 'Canvas file uploads are disabled on this deployment.' : current.page.upload_block==='permission_denied'
          ? 'You don’t have permission to upload assets. Contact your workspace admin.' : 'File uploads are unavailable.'}</p>}
        {canEdit&&shown.length>0&&<p className="text-xs text-muted-foreground">Select a file, or drag a Canvas-ready tile to the viewer or timeline.</p>}
      </>}
      <ShelfGrid>{pendingUpload&&<AssetUploadTile file={pendingUpload.file} state={pendingUpload.state}
        onRetry={canEdit&&current?.page?.can_upload?()=>void upload(pendingUpload.file,pendingUpload.key):undefined}/>}
      {shown.map(asset=><ShelfTile key={shelfId(asset)} name={asset.name} kind={asset.kind} detail={asset.insertable?'Canvas-ready':canImport(asset)?'Available to import':'Library only'}
        selected={selected===shelfId(asset)} onClick={()=>pick(asset)} onDoubleClick={()=>insert(asset)}
        onDragStart={canEdit&&asset.insertable?e=>{pick(asset);startDrag(e,{type:'asset',asset})}:undefined}>
        {actor&&site&&<LibraryPoster asset={asset} actor={actor} site={site}/>}
      </ShelfTile>)}</ShelfGrid>
      {current?.page&&<>
        {!shown.length&&!pendingUpload&&<p className="text-xs text-muted-foreground">{query?'No matching assets.':'No assets in this workspace library yet.'}</p>}
        {(after||current.page.next)&&<div className="flex flex-wrap gap-1">{after&&<Button size="sm" variant="ghost" onClick={()=>changePage(null)}>First</Button>}{current.page.next&&<Button size="sm" variant="ghost" onClick={()=>changePage(current.page!.next)}>More assets</Button>}</div>}
        {canEdit&&mediaEnabled&&!current.page.workspace_media_only&&!current.page.video_only&&<p className="text-xs text-muted-foreground">Verified media attachments can start private analysis under workspace policy. Workspace image and video copies are for display only.</p>}
      </>}
    </div>
    {chosen && current?.page ? <footer role="group" aria-label="Selected asset" className={styles.assetFooter}>
      <p className="flex min-w-0 items-baseline gap-2 text-xs"><span className="shrink-0 text-muted-foreground">Selected asset</span>
        <strong className="truncate" title={chosen.name}>{chosen.name}</strong></p>
      {selectionAction(chosen,current.page)}
      {notice&&<p role="status" className="text-muted-foreground">{notice}</p>}
    </footer> : notice&&<p role="status" className="border-t py-2 text-xs text-muted-foreground">{notice}</p>}
  </section>
}