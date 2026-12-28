'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize, Minus, Plus, X } from '@/app/components/ui/icons'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { Button } from '@/app/components/ui/button'
import { paper, type PaperSize } from './paper'

type Props={format:PaperSize;pages:number;children:ReactNode;actions?:ReactNode}

export function DocumentViewer({format,pages,children,actions}:Props) {
  const root=useRef<HTMLDivElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const [mode,setMode]=useState<'inline'|'fullscreen'|'dialog'>('inline')
  const expanded=mode!=='inline'
  const [zoom,setZoom]=useState(100)
  useEffect(()=>{
    function sync() {
      if (document.fullscreenElement===root.current) setMode('fullscreen')
      else setMode(previous=>previous==='fullscreen'?'inline':previous)
    }
    document.addEventListener('fullscreenchange',sync)
    return ()=>document.removeEventListener('fullscreenchange',sync)
  },[])
  async function toggle() {
    if (dialog.current?.open) return dialog.current.close()
    if (document.fullscreenElement===root.current) return document.exitFullscreen()
    if (document.fullscreenEnabled && root.current?.requestFullscreen) {
      try {await root.current.requestFullscreen();return} catch { /* Use the modal viewer on restricted browsers. */ }
    }
    if (dialog.current?.showModal) {
      dialog.current.showModal()
      setMode('dialog')
    }
  }
  const size=paper[format]
  const viewer=<>
    <div className={`sticky ${expanded?'top-0':'top-[var(--sign-header,0px)]'} z-10 flex min-w-0 shrink-0 items-center justify-between gap-1 border-b bg-card px-2 py-1.5 sm:px-4`}>
      <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <span className="hidden md:inline">{size.label} ·</span>
        <span className="whitespace-nowrap">{pages} {pages===1?'page':'pages'}</span>
      </div>
      <div className="flex items-center gap-0.5">
        <ToolbarIconButton label="Zoom out" className="size-8" disabled={zoom<=75} onClick={()=>setZoom(zoom-25)}><Minus className="size-4"/></ToolbarIconButton>
        <Button size="sm" variant="ghost" className="h-8 w-14 px-1 text-xs tabular-nums" aria-label="Reset zoom" title="Reset zoom" onClick={()=>setZoom(100)}>{zoom}%</Button>
        <ToolbarIconButton label="Zoom in" className="size-8" disabled={zoom>=250} onClick={()=>setZoom(zoom+25)}><Plus className="size-4"/></ToolbarIconButton>
        <span className="mx-1 h-4 border-l"/>
        {actions}
        <ToolbarIconButton className="size-8" label={expanded?'Exit fullscreen':'Enter fullscreen'} onClick={toggle}>
          {expanded?<X className="size-4"/>:<Maximize className="size-4"/>}
        </ToolbarIconButton>
      </div>
    </div>
    <div className={`min-h-0 overflow-auto bg-muted/70 p-2 sm:p-5 ${expanded?'flex-1 overscroll-contain':''}`} tabIndex={0} role="region" aria-label="Document pages">
      <div className="mx-auto space-y-5 [container-type:inline-size]" style={{width:`${zoom}%`,maxWidth:`${size.width*zoom/100}pt`}}>
        {children}
      </div>
    </div>
  </>
  return <>
    <div ref={root} className={`flex min-h-0 min-w-0 flex-col bg-background ${mode==='fullscreen'?'h-dvh':mode==='dialog'?'hidden':'overflow-clip rounded-xl border shadow-sm'}`}>
      {mode!=='dialog' && viewer}
    </div>
    <dialog ref={dialog} data-document-viewer aria-label="Fullscreen document" className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-background p-0 text-foreground open:flex open:flex-col"
      onClose={()=>setMode('inline')}>{mode==='dialog' && viewer}</dialog>
  </>
}