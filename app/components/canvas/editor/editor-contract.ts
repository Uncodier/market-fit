import type { CanvasReceipt } from '@/lib/canvas/contracts'
import type { ScreenContextHint } from '@/lib/canvas/screen-context'

export interface CanvasEditorSelection {
  hint:ScreenContextHint; label:string|null; readOnly?:boolean
  video?: { layer:string; name:string; duration:number }
}
export interface CanvasEditorProps {
  canvasId:string; version?:number; initialHeadVersion?: number; surface:'page'|'embedded'; detail:'compact'|'full';
  onSaved?:(receipt:CanvasReceipt)=>void; onClose?:()=>void; onEditMode?:()=>void; onSelectionChange?:(selection:CanvasEditorSelection|null)=>void;
  onOpenCopy?:(receipt:CanvasReceipt)=>void; onEditLatest?:()=>void; onViewVersion?:(version:number)=>void
}
export interface CanvasEditorHandle {
  flush():Promise<CanvasReceipt>; flushSelection(frozen:CanvasEditorSelection):Promise<CanvasEditorSelection>;
  getSelection():CanvasEditorSelection|null; clearSelection():void; isDirty():boolean; discard():boolean; receiveReceipt(receipt:CanvasReceipt):void
}