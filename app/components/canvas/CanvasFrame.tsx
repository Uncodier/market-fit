'use client'

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { createFrameDocument, createFrameIdentity, frameAudioGain, frameSample, frameSelection, type FrameMode, type FrameGesture, type FrameNestedSelection } from '@/lib/canvas/frame-document'
import { frameAssetBytes, frameAssetPlans, loadFrameAssets } from '@/lib/canvas/frame-assets'
import { readDemoLocalAsset } from '@/app/canvas/demo/recorded-media'
import { useIsolatedCanvasAdapter } from './editor/isolated-adapter'
import type { CanvasDocument, CanvasElement } from '@/lib/canvas/document'

export type CanvasFrameProps = {
  document: CanvasDocument; mode: FrameMode; timeMs: number; playing?: boolean; canvasId?: string; version?: number
  className?: string; gesture?: FrameGesture | null; onSelect?: (id: string, element?: CanvasElement) => void; onEditText?: (id: string) => void
  onTextEdit?: (id: string, kind: FrameTextEvent, text?: string) => void
  nestedSelection?: FrameNestedSelection
}
export type FrameTextEvent = 'text-input' | 'text-commit' | 'text-cancel' | 'text-overflow' | 'text-unavailable'
export type CanvasFrameHandle = {
  pickAt: (kind: 'select' | 'text', clientX: number, clientY: number) => void
  openText: (id: string) => boolean; closeText: (id: string) => void
}

/** No authored DOM, media URL, script or global frame message listener in the editor.
 * Each projection gets a new opaque browsing context, nonce and one-use message port. */
export const CanvasFrame = forwardRef<CanvasFrameHandle, CanvasFrameProps>(function CanvasFrame({ document: doc, mode, timeMs, playing = false, canvasId, version, gesture, onSelect, onEditText, onTextEdit, className, nestedSelection }, ref) {
  const host = useRef<HTMLDivElement>(null), live = useRef({ timeMs,playing,onSelect,onEditText,onTextEdit,gesture })
  const selected = useRef(nestedSelection)
  const bridge = useRef<(CanvasFrameHandle & { seek: () => void; highlight: () => void }) | null>(null)
  useImperativeHandle(ref, () => ({ pickAt: (kind,x,y) => bridge.current?.pickAt(kind,x,y),
    openText: id => bridge.current?.openText(id) ?? false, closeText: id => bridge.current?.closeText(id) }), [])
  const isolated = useIsolatedCanvasAdapter()
  const demoSite = isolated?.siteId
  const scope = useWorkspaceAccessSnapshot(), actorId = isolated ? undefined : scope?.actor, siteId = isolated ? undefined : scope?.siteId
  useLayoutEffect(() => { live.current = { timeMs,playing,onSelect,onEditText,onTextEdit,gesture }; bridge.current?.seek() },[timeMs,playing,onSelect,onEditText,onTextEdit,gesture])
  const layerSlot = nestedSelection?.layer, elementSlot = nestedSelection?.element
  useLayoutEffect(() => {
    selected.current = layerSlot === undefined || elementSlot === undefined ? undefined : {layer:layerSlot,element:elementSlot}
    bridge.current?.highlight()
  },[layerSlot,elementSlot])
  useLayoutEffect(() => {
    const parent = host.current
    if (!parent) return
    const controller = new AbortController(), key = createFrameIdentity(), frame = window.document.createElement('iframe')
    const token = key.session, channel = new MessageChannel()
    let bound = false, ready = false, editing = -1
    frame.title = mode === 'design' ? 'Canvas design stage' : 'Canvas isolated preview (authored scripts disabled)'
    frame.setAttribute('sandbox','allow-scripts') // The nonce only admits our pinned renderer, never authored scripts.
    frame.setAttribute('allow',"camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen 'none'; clipboard-read 'none'; clipboard-write 'none'")
    frame.referrerPolicy = 'no-referrer'; frame.tabIndex = -1
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0'
    const sendSample = () => {
      if (!ready || controller.signal.aborted) return
      const p = frameSample(doc,live.current.timeMs,live.current.gesture)
      channel.port1.postMessage([token,'seek',p,live.current.playing,frameAudioGain(doc,live.current.timeMs)],[p.buffer])
    }
    const highlight = () => {
      if (!ready || controller.signal.aborted || mode !== 'design') return
      channel.port1.postMessage([token,'highlight',selected.current?.layer ?? -1,selected.current?.element ?? -1])
    }
    channel.port1.onmessage = ({ data }) => {
      if (controller.signal.aborted) return
      if (!ready && Array.isArray(data) && data.length===2 && data[0]===token && data[1]==='ready') {
        ready = true; sendSample(); highlight()
        if (demoSite) void (async () => {
          let remaining = 32 * 1024 * 1024
          for (const plan of frameAssetPlans(doc)) {
            if (controller.signal.aborted || !remaining) break
            if (plan.workspaceVideoDigest) continue
            const asset = await readDemoLocalAsset(demoSite, plan.id)
            if (!asset || asset.kind !== plan.kind || asset.bytes.byteLength > remaining) continue
            try {
              const bytes = frameAssetBytes(plan.kind, asset.mime, new Uint8Array(asset.bytes))
              if (controller.signal.aborted) break
              if (bytes.byteLength > remaining) continue
              remaining -= bytes.byteLength
              channel.port1.postMessage([token,'asset',plan.indices,asset.mime,bytes,plan.role],[bytes])
            } catch { /* Keep the placeholder for this asset. */ }
          }
        })().catch(() => { /* Unavailable local media keeps the frame placeholder. */ })
        else if (canvasId && version && actorId && siteId) void loadFrameAssets(doc,{canvasId,version,actorId,siteId},controller.signal,(plan,mime,bytes) => {
          channel.port1.postMessage([token,'asset',plan.indices,mime,bytes,plan.role],[bytes])
        })
        return
      }
      if (!ready) return
      if (editing >= 0 && Array.isArray(data) && data[0] === token && data[2] === editing) {
        const kind = data[1], id = doc.layers[editing].id
        if ((kind === 'text-input' || kind === 'text-commit') && data.length === 4 && typeof data[3] === 'string' && data[3].length <= 262144) {
          live.current.onTextEdit?.(id,kind,data[3]); return
        }
        if ((kind === 'text-cancel' || kind === 'text-overflow' || kind === 'text-unavailable') && data.length === 3) {
          live.current.onTextEdit?.(id,kind); return
        }
      }
      const picked = frameSelection(doc,mode,token,data)
      if (picked?.kind === 'select') live.current.onSelect?.(picked.id,picked.element)
      else if (picked?.kind === 'text') live.current.onEditText?.(picked.id)
    }
    frame.onload = () => {
      if (bound || controller.signal.aborted || !frame.contentWindow) return
      bound = true
      // A wildcard target is necessary for an opaque origin. The port is transferred
      // only to this element's actual WindowProxy, not exposed via window broadcast.
      frame.contentWindow.postMessage(['canvas-bind-v1',token],'*',[channel.port2])
    }
    frame.srcdoc = createFrameDocument(doc,mode,key); parent.appendChild(frame)
    bridge.current = { seek:sendSample, highlight, openText(id) {
      if (!ready || mode !== 'design' || editing >= 0) return false
      const i = doc.layers.findIndex(l => l.id === id && l.kind === 'text' && l.editable && !l.locked && l.text !== null)
      if (i < 0) return false
      editing = i; channel.port1.postMessage([token,'text-open',i]); return true
    }, closeText(id) {
      if (editing < 0 || doc.layers[editing].id !== id) return
      channel.port1.postMessage([token,'text-close',editing]); editing = -1
    }, pickAt(kind,clientX,clientY) {
      if (!ready || mode !== 'design') return
      // The overlay is in the host, but paint order and nested SVG hits belong to the frame.
      const rect = frame.getBoundingClientRect(), x = (clientX-rect.left)/rect.width, y = (clientY-rect.top)/rect.height
      if (x >= 0 && x < 1 && y >= 0 && y < 1) channel.port1.postMessage([token,'pick',kind,x,y])
    } }
    return () => {
      controller.abort(); ready = false; bridge.current = null; frame.onload = null
      channel.port1.onmessage = null; channel.port1.close(); channel.port2.close(); frame.remove()
    }
  },[doc,mode,canvasId,version,actorId,siteId,demoSite])
  return <div ref={host} className={className} style={{ width:'100%',height:'100%' }} />
})