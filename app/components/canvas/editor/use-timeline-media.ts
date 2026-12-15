import { useEffect, useMemo, useState } from 'react'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { loadDemoFrameAssets } from '@/app/canvas/demo/load-frame-assets'
import { frameAssetKey, frameAssetPlans, loadFrameAssetPlans, type FrameAssetPlan } from '@/lib/canvas/frame-assets'
import type { CanvasDocument } from '@/lib/canvas/model-types'
import { useIsolatedCanvasAdapter } from './isolated-adapter'

const isVisual = (kind: string) => kind === 'image' || kind === 'svg' || kind === 'video'

export function useTimelineMedia(doc: CanvasDocument, expanded: boolean, canvasId?: string, version?: number) {
  const scope = useWorkspaceAccessSnapshot(), demoSite = useIsolatedCanvasAdapter()?.siteId
  const actorId = demoSite ? undefined : scope?.actor, siteId = demoSite ? undefined : scope?.siteId
  const { keys, byLayer } = useMemo(()=>{
    const plans = frameAssetPlans(doc,isVisual), byLayer = new Map<number,string>()
    for (const plan of plans) for (const index of plan.indices) byLayer.set(index,frameAssetKey(plan))
    // Reordering, moving and changing the style of a clip do not reload its bytes.
    return { keys:plans.map(frameAssetKey).sort().join(','), byLayer }
  },[doc])
  const request = useMemo(()=>{
    if (!expanded || !keys || !demoSite && (!canvasId || !version || !actorId || !siteId)) return null
    const plans = keys.split(',').map((key): FrameAssetPlan => {
      const [kind,id,digest] = key.split(':')
      return { kind,id,indices:[],role:'media', ...(digest && (kind === 'image' ? {workspaceImageDigest:digest} : {workspaceVideoDigest:digest})) }
    })
    return { plans, demoSite, scope:canvasId && version && actorId && siteId ? {canvasId,version,actorId,siteId} : null }
  },[expanded,keys,demoSite,canvasId,version,actorId,siteId])
  const [result,setResult] = useState<{request: NonNullable<typeof request>; urls: Map<string,string>}>()

  useEffect(()=>{
    if (!request) return
    const abort = new AbortController(), issued: string[] = []
    function add(plan: FrameAssetPlan, mime: string, bytes: ArrayBuffer) {
      if (abort.signal.aborted || !request) return
      const url = URL.createObjectURL(new Blob([bytes],{type:mime}))
      issued.push(url)
      setResult(previous=>({ request, urls:new Map([...(previous?.request===request ? previous.urls : []),[frameAssetKey(plan),url]]) }))
    }
    if (request.demoSite) void loadDemoFrameAssets(request.demoSite,request.plans,abort.signal,add)
    else if (request.scope) void loadFrameAssetPlans(request.plans,request.scope,abort.signal,add)
    return ()=>{abort.abort();for (const url of issued) URL.revokeObjectURL(url)}
  },[request])

  // Never paint old private pixels after the workspace identity or revision changes.
  const urls = result?.request === request ? result.urls : undefined
  return (index: number) => urls?.get(byLayer.get(index) ?? '')
}