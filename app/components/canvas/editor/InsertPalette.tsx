import type { ReactNode } from 'react'
import { canvasTriangle, polygonFill, polygonPoints } from '@/lib/canvas/polygon'
import { canvasCircle } from '@/lib/canvas/preset-shape'
import { AssetTypeArtwork, ShelfGrid, ShelfTile } from './ShelfTiles'
import type { RecordingKind, ShelfDragStart, ShelfLayer } from './shelf-drag'
import styles from './insert-palette.module.css'

const recordingBlocks = [{ kind:'audio', name:'New audio' }, { kind:'video', name:'New video' }] as const

const lowerThird = '<div style="background:#26334a;color:white;padding:12px 20px"><small style="color:#aacbbe;letter-spacing:2px">ON SCREEN</small><br><strong style="font-size:28px">Speaker name</strong></div>'
const blocks = [
  { name:'Title', kind:'Text', layer:{kind:'text',name:'Title'}, art:<span className={styles.title}>Title</span> },
  { name:'Box', kind:'Shape', layer:{kind:'box'}, art:<span className={styles.box}/> },
  { name:'Lower third', kind:'HTML', layer:{kind:'html',name:'Lower third',html:lowerThird},
    art:<span className={styles.lowerThird}><small>ON SCREEN</small><strong>Speaker name</strong></span> },
  { name:'Circle', kind:'Shape', layer:{kind:'svg',name:'Circle',html:canvasCircle},
    art:<span className={styles.circle} style={{backgroundColor:polygonFill}}/> },
  { name:'Triangle', kind:'Shape', layer:{kind:'svg',name:'Triangle',html:canvasTriangle,width:160,height:160},
    art:<svg viewBox="0 0 100 100"><polygon points={polygonPoints(3)} fill={polygonFill}/></svg> },
] satisfies { name:string; kind:string; layer:ShelfLayer; art:ReactNode }[]

export const customFragmentLabel = 'Custom HTML or SVG'
export const addImageLabel = 'Add image'
type Props = {canEdit:boolean;insert:(layer:ShelfLayer)=>void;startDrag:ShelfDragStart;onCustom:()=>void;onRecord?:(kind:RecordingKind)=>void;onImage?:()=>void}
export function InsertPalette({canEdit,insert,startDrag,onCustom,onRecord,onImage}:Props) {
  return <section aria-label="Insert blocks" className="space-y-3">
    <header><h3 className="text-sm font-semibold">Building blocks</h3>
      <p className="mt-1 text-xs text-muted-foreground">{canEdit?'Click to add at the playhead, or drag a block to the viewer or timeline.':'Open an editable revision to add blocks.'}</p></header>
    <ShelfGrid>{blocks.map(({name,kind,layer,art})=><ShelfTile key={name} name={name} label={`Add ${name.toLowerCase()}`} kind={kind}
      disabled={!canEdit} onClick={()=>{if(canEdit)insert(layer)}} onDragStart={canEdit?e=>startDrag(e,{type:'layer',layer}):undefined}>{art}</ShelfTile>)}
      {onImage && <ShelfTile name={addImageLabel} kind="Image" disabled={!canEdit} onClick={onImage}
        onDragStart={canEdit?e=>startDrag(e,{type:'image'}):undefined}><AssetTypeArtwork kind="image"/></ShelfTile>}
      {onRecord && recordingBlocks.map(({name,kind})=><ShelfTile key={kind} name={name} kind={kind.toUpperCase()} disabled={!canEdit}
        onClick={()=>onRecord(kind)} onDragStart={canEdit?e=>startDrag(e,{type:'recording',kind}):undefined}>
        <AssetTypeArtwork kind={kind}/>
      </ShelfTile>)}
      <ShelfTile name={customFragmentLabel} kind="HTML / SVG" disabled={!canEdit}
        onClick={onCustom} onDragStart={canEdit?e=>startDrag(e,{type:'custom'}):undefined}>
        <span className={styles.code}>{'</>'}</span>
      </ShelfTile>
    </ShelfGrid>
  </section>
}