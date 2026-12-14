"use client"

import { useState } from 'react'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { CanvasBrowser, type CanvasChoice } from './library/CanvasBrowser'
import { CanvasProjectForm, type ProjectAction } from './library/CanvasProjectForm'
import { CanvasLibraryGate } from './CanvasLibraryGate'

export type { CanvasChoice }
export function CanvasPicker({ open, onOpenChange, onSelect, initialAction }: { open: boolean; onOpenChange: (open: boolean) => void; onSelect: (choice: CanvasChoice) => void; initialAction?: 'new' }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <DialogContent size="lg">
    <CanvasLibraryGate><PickerContent initialAction={initialAction} onChoose={choice => { onSelect(choice); onOpenChange(false) }} /></CanvasLibraryGate>
  </DialogContent>}</Dialog>
}

function PickerContent({ onChoose, initialAction }: { onChoose: (choice: CanvasChoice) => void; initialAction?: 'new' }) {
  const [action, setAction] = useState<ProjectAction | null>(initialAction === 'new' ? {kind:'new'} : null)
  if (action) return <CanvasProjectForm action={action} onCancel={() => setAction(null)} onSaved={(receipt, title) => onChoose({ canvasId: receipt.canvas_id, version: receipt.version, title })} />
  return <><DialogHeader><DialogTitle>Choose canvas</DialogTitle><DialogDescription>Select an original to edit, or make a copy from its actions.</DialogDescription></DialogHeader>
    <DialogBody><CanvasBrowser pick onChoose={onChoose} onAction={setAction} /></DialogBody></>
}