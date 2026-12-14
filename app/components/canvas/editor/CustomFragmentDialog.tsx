import { useMemo, useState } from 'react'
import { Dialog, DialogBody, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { parseCanvasDocument } from '@/lib/canvas/document'
import { projection } from '@/lib/canvas/projection'
import type { ShelfLayer } from './shelf-drag'
import { CanvasField } from './CanvasField'
import { CanvasDialogContent, CanvasOverlayButton } from './CanvasOverlay'
import { Choice } from './controls'

/** Preview the inert projection, not the authored markup, in a scriptless frame with no network access. */
function FragmentPreview({ source }: { source:string }) {
  const srcDoc=useMemo(()=>{
    if(!source.trim() || source.length>32768)return null
    const {html,css}=projection(parseCanvasDocument(source))
    if(!html.trim())return null
    return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>*{box-sizing:border-box}html,body,#cv-stage{width:100%;height:100%;overflow:hidden;margin:0}body{font:14px system-ui;background:#fff;color:#222}svg{max-width:100%;max-height:100%}${css}</style><div id="cv-stage">${html}</div>`
  },[source])
  if(!source.trim())return null
  return srcDoc?<iframe title="Custom block preview" sandbox="" referrerPolicy="no-referrer" tabIndex={-1} srcDoc={srcDoc} className="pointer-events-none h-20 w-full rounded-md border bg-white"/>
    :<span className="text-xs text-muted-foreground">Preview unavailable</span>
}

export function CustomFragmentDialog({canEdit,onInsert,onClose,restoreFocus}: {
  canEdit:boolean; onInsert:(layer:ShelfLayer)=>void; onClose:()=>void; restoreFocus:()=>void
}) {
  const [kind,setKind]=useState<'html'|'svg'>('html'),[html,setHtml]=useState(''),[name,setName]=useState('')
  const [error,setError]=useState('')
  const ready=canEdit&&!!html.trim()
  return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
    <CanvasDialogContent onCloseAutoFocus={e=>{e.preventDefault();restoreFocus()}}>
      <DialogHeader>
        <DialogTitle>Insert custom HTML or SVG</DialogTitle>
        <DialogDescription>Paste a fragment to add it to the Canvas.</DialogDescription>
      </DialogHeader>
      <DialogForm onSubmit={e=>{
        e.preventDefault()
        if(!ready)return
        try{onInsert({kind,html,name:name.trim()||kind.toUpperCase()});onClose()}
        catch(cause){setError(cause instanceof Error?cause.message:'Could not insert this fragment.')}
      }}>
        <DialogBody className="grid content-start gap-3">
          <Choice label="Fragment type" value={kind} options={[{value:'html',label:'HTML'},{value:'svg',label:'SVG'}]}
            onChange={value=>{setKind(value==='svg'?'svg':'html');setError('')}} />
          <CanvasField label="Fragment name">{control => <Input {...control} maxLength={200} placeholder="Optional" value={name} onChange={e=>setName(e.target.value)} />}</CanvasField>
          <CanvasField label="Fragment markup" error={error}>{control => <Textarea {...control} maxLength={262144} spellCheck={false} className="font-mono"
            placeholder="Paste HTML or SVG…" value={html} onChange={e=>{setHtml(e.target.value);setError('')}} />}</CanvasField>
          <FragmentPreview source={html}/>
        </DialogBody>
        <DialogFooter>
          <CanvasOverlayButton type="button" onClick={onClose}>Cancel</CanvasOverlayButton>
          <CanvasOverlayButton type="submit" disabled={!ready}>Insert fragment</CanvasOverlayButton>
        </DialogFooter>
      </DialogForm>
    </CanvasDialogContent>
  </Dialog>
}