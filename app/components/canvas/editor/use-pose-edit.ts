import { useEffect, useState } from 'react'
import type { CanvasDocument, CanvasGeometry, CanvasLayer, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { editCanvasLayer } from '@/lib/canvas/document'
import { planPoseEdit } from '@/lib/canvas/pose-edit'
import type { CanvasClock } from './clock'
import type { CanvasDraftSession } from './draft-session'

type Request = {
  session: CanvasDraftSession; generation: number; id: string; time: number
  focus: HTMLElement | null; keyframe: CanvasLayerPatch; wholeClip: CanvasLayerPatch
}

export function usePoseEdit({session,doc,clock,selected,allowed,report}: {
  session: CanvasDraftSession; doc: CanvasDocument; clock: CanvasClock; selected?: CanvasLayer; allowed: boolean; report:(message:string)=>void
}) {
  const [request,setRequest] = useState<Request | null>(null)
  const current = session.getState()
  const pending = request && allowed && session.editable && request.session === session && request.generation === current.generation &&
    selected?.editable && !selected.locked && selected.id === request.id ? request : null
  // Retire an invalid choice in this render, so reselecting a clip cannot revive it.
  if (request && !pending) setRequest(null)
  useEffect(()=>{
    if (!pending) return
    return clock.subscribe(()=>{
      const at = clock.get()
      if (at.time !== pending.time || at.playing) setRequest(current=>current === pending ? null : current)
    })
  },[clock,pending])

  function requestPose(id: string, time: number, changes: Partial<CanvasGeometry>, focus?: HTMLElement) {
    const state = session.getState(), at = clock.get()
    if (!allowed || pending || !session.editable || selected?.id !== id || !selected.editable || selected.locked ||
      state.source !== doc.source || at.playing || at.time !== time) throw new Error('Return to this clip and playhead position before editing.')
    const plan = planPoseEdit(selected,time,changes)
    if (plan.kind === 'direct') {
      if (Object.keys(plan.patch).length) session.edit(editCanvasLayer(doc,id,plan.patch),doc.source)
      return
    }
    const active = document.activeElement
    setRequest({session,generation:state.generation,id,time,focus:focus ?? (active instanceof HTMLElement ? active : null),
      keyframe:plan.keyframe,wholeClip:plan.wholeClip})
  }

  function apply(choice: 'keyframe'|'wholeClip') {
    if (!pending) return
    try {
      const state = session.getState(), at = clock.get()
      if (!session.editable || state.source !== doc.source || state.generation !== pending.generation || at.playing || at.time !== pending.time) {
        throw new Error('The clip or playhead changed. Edit the property again.')
      }
      session.edit(editCanvasLayer(doc,pending.id,pending[choice]),doc.source)
      report('')
    } catch (error) { report(error instanceof Error ? error.message : 'Could not apply this change.') }
    finally { setRequest(null) }
  }

  return {pending,dismiss:()=>setRequest(null),requestPose,apply}
}