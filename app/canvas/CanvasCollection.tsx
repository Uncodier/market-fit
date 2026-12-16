"use client"

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CanvasBrowser } from '@/app/components/canvas/library/CanvasBrowser'
import { CanvasProjectForm, type ProjectAction } from '@/app/components/canvas/library/CanvasProjectForm'
import { Dialog, DialogContent } from '@/app/components/ui/dialog'
import { CanvasCollectionWithAssistant } from '@/app/components/screen-assistant/CanvasScreenWithAssistant'

export function CanvasCollection() {
  const router = useRouter()
  const [action, setAction] = useState<ProjectAction | null>(null)
  const [epoch, setEpoch] = useState(0)
  const refresh = useCallback(() => setEpoch(v => v + 1), [])
  return <>
    <CanvasBrowser wrapResults={results => <CanvasCollectionWithAssistant onReceipt={refresh}>{results}</CanvasCollectionWithAssistant>}
      revision={String(epoch)} onChoose={choice => router.push(`/canvas/${choice.canvasId}`)} onAction={setAction} />
    <Dialog open={!!action} onOpenChange={open => { if (!open) setAction(null) }}>{action && <DialogContent>
      <CanvasProjectForm action={action} onCancel={() => setAction(null)} onReconciled={() => { setAction(null); setEpoch(v => v + 1) }} onSaved={receipt => {
        setAction(null)
        if (action.kind === 'new' || action.kind === 'clone') router.push(`/canvas/${receipt.canvas_id}`)
        else setEpoch(v => v + 1)
      }} />
    </DialogContent>}</Dialog>
  </>
}