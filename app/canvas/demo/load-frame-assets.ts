import { frameAssetBytes, workspacePlanDigest, type AssetReceiver, type FrameAssetPlan } from '@/lib/canvas/frame-assets'
import { readDemoLocalAsset } from './recorded-media'

/** Demo plans can resolve local assets only. Never substitute an IndexedDB row
 * for a real workspace reference, even if the asset UUID and kind match. */
export async function loadDemoFrameAssets(site: string, plans: readonly FrameAssetPlan[], signal: AbortSignal, send: AssetReceiver) {
  let room = 32 * 1024 * 1024
  for (const plan of plans.slice(0,64)) {
    if (signal.aborted || !room) break
    if (workspacePlanDigest(plan) !== undefined) continue
    try {
      const asset = await readDemoLocalAsset(site,plan.id)
      if (signal.aborted || !asset || asset.kind !== plan.kind || asset.bytes.byteLength > room) continue
      const bytes = frameAssetBytes(plan.kind,asset.mime,new Uint8Array(asset.bytes))
      if (bytes.byteLength > room) continue
      room -= bytes.byteLength
      send(plan,asset.mime,bytes)
    } catch { /* Unavailable local media keeps the placeholder; no live fallback. */ }
  }
}