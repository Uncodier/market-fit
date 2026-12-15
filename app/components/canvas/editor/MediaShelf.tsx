import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { CanvasMediaBin, type CanvasBinAsset } from '../CanvasMediaBin'
import { DemoAssetLibrary } from '@/app/canvas/demo/DemoAssetLibrary'
import { InsertPalette } from './InsertPalette'
import type { RecordingKind, ShelfDragStart, ShelfLayer } from './shelf-drag'
import { Action } from './controls'
import styles from './editor-layout.module.css'
import { useIsolatedCanvasAdapter } from './isolated-adapter'

const tabs = ['Assets', 'Insert', 'History'] as const
export type ShelfTab = typeof tabs[number]
type Props = {
  canEdit:boolean; mediaEnabled:boolean; insert:(n:ShelfLayer)=>void; onAsset:(a:CanvasBinAsset)=>void; pick:(a:CanvasBinAsset)=>void; startDrag:ShelfDragStart
  tab:ShelfTab; onTabChange:(tab:ShelfTab)=>void; expanded:boolean; onExpandedChange:(expanded:boolean)=>void
  reserved:boolean; historyDisabled:boolean; historyPanel:ReactNode; assetSearchRequest:number; onCustom:()=>void; onRecord?:(kind:RecordingKind)=>void; onImage?:()=>void
}
export function MediaShelf({canEdit,mediaEnabled,insert,onAsset,pick,startDrag,tab,onTabChange,expanded,onExpandedChange,reserved,historyDisabled,historyPanel,assetSearchRequest,onCustom,onRecord,onImage}:Props) {
  const isolated=useIsolatedCanvasAdapter()
  const shelfRef=useRef<HTMLElement>(null), lastSearchRequest=useRef(assetSearchRequest)
  const contentsRef=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const contents=contentsRef.current
    if(!contents)return
    contents.scrollTop=0
    const browser=tab==='Assets'&&contents.querySelector<HTMLElement>(`.${styles.assetBrowser}`)
    if(browser)browser.scrollTop=0
  },[tab])
  useEffect(()=>{
    if(lastSearchRequest.current===assetSearchRequest)return
    const frame=requestAnimationFrame(()=>{
      lastSearchRequest.current=assetSearchRequest
      shelfRef.current?.querySelector<HTMLInputElement>('[data-canvas-asset-search]')?.focus()
    })
    return ()=>cancelAnimationFrame(frame)
  },[assetSearchRequest])
  const items=useMemo(()=>tabs.map(value=>({value,label:value==='History'?'Versions':value,disabled:reserved||(value==='History'&&historyDisabled)})),[reserved,historyDisabled])
  const select=(value:string)=>{const next=tabs.find(t=>t===value);if(next)onTabChange(next)}
  return <aside ref={shelfRef} className={styles.shelf} aria-label="Project sidebar" data-tab={tab}>
    <div className={styles.shelfToggle}><Action disabled={reserved&&expanded} aria-expanded={expanded} onClick={()=>onExpandedChange(!expanded)}>{expanded?'Close project panel':'Open project panel'}</Action></div>
    <Tabs ref={contentsRef} className={styles.shelfContents} data-open={expanded} value={tab} onValueChange={select}>
      <ResponsiveTabsList tabs={items} activeTab={tab} onTabChange={select} aria-label="Project panels" overflowLabel="More project panels"
        containerClassName={`${styles.shelfBar} justify-center`} className="h-8 rounded-full bg-secondary/70 p-[0.3rem]" triggerClassName="px-1 py-1 text-xs" />
      <TabsContent value="Assets" className={isolated?undefined:styles.assetPanel} forceMount hidden={tab!=='Assets'}>{isolated
        ? <DemoAssetLibrary siteId={isolated.siteId} canEdit={canEdit} insert={insert} onAsset={onAsset} startDrag={startDrag}/>
        : <CanvasMediaBin canEdit={canEdit} mediaEnabled={mediaEnabled} onSelect={pick} onInsert={onAsset} onFont={onAsset} startDrag={startDrag}/>}</TabsContent>
      <TabsContent value="Insert" forceMount hidden={tab!=='Insert'}>
        <InsertPalette canEdit={canEdit} insert={insert} startDrag={startDrag} onCustom={onCustom} onRecord={onRecord} onImage={onImage}/>
      </TabsContent>
      <TabsContent value="History">{historyPanel}</TabsContent>
    </Tabs>
  </aside>
}
