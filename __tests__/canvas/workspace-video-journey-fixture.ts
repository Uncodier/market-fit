import { createHash, randomUUID } from 'node:crypto'
import type { CanvasRpcArgs } from '@/lib/canvas/contracts/rpc'
import { createCanvasStarter } from '@/lib/canvas/document'
import ids from '../../scripts/e2e/canvas-offline/identity.json'

// Four solid-red VP8 frames, generated locally (lavfi color=red:size=32x24:rate=4).
// Real container and pixels, no decoder/encoder installation or sample download needed.
export const redClip = Buffer.from(
  'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEl7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjIuMTIuMTAyV0GNTGF2ZjYyLjEyLjEwMkSJiECPQAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYioN2vXrJT/ppyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgkLCBILqBGJqBAlWwhFW5gQESVMNn2HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAyc3OyY8CLY8WIqDdr16yU/6ZnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMiBsaWJ2cHgfQ7Z1QIjngQCjvoEAAIAQAwCdASogABgAAEcIhYWIhYSIAgICdaoD+AP6AghZDL0A/v1u8//jmTcwxP+Obf/xYTwOKMj/8VEAo5WBAPoAsQEABRCsABgAGFgv9AAIcACjlYEB9ACxAQAFEKwAGAAYWC/0AAhwAKOVgQLuALEBAAUQrAAYABhYL/QACHAA', 'base64')
export const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const ok = (data: unknown) => ({ data, error: null })

// Only the user client is doubled. Admission does not create bytes; playback can read only
// the actual object written by upload and a revision actually written by the editor.
export function videoJourneyStore() {
  const title = 'Offline video studio'
  const revisions = [createCanvasStarter({ title })], objects = new Map<string, Buffer>()
  const generation = randomUUID()
  let admitted: CanvasRpcArgs['canvas_admit_source'] | undefined
  const key = () => admitted && `${ids.site}/${admitted.p_asset_id}/${admitted.p_digest}.${admitted.p_ext}`
  const snapshot = ({ p_canvas_id, p_version }: CanvasRpcArgs['canvas_snapshot']) => {
    const version = p_version ?? revisions.length, html = revisions[version - 1]
    if (p_canvas_id !== ids.id || !html) return ok({ error: { code: 'not_found' } })
    return ok({ canvas_id: ids.id, html, version, head_version: revisions.length, title, bytes: Buffer.byteLength(html),
      sha256: sha256(html), runtime_version: '1', width: 1920, height: 1080, duration_ms: 5000, archived_at: null,
      permissions: { insert: true, update: true, delete: false } })
  }
  const command = ({ p_command: cmd }: CanvasRpcArgs['canvas_command']) => {
    if (cmd.action !== 'replace' || cmd.canvas_id !== ids.id || cmd.expected_version !== revisions.length) throw Error('Unexpected save')
    revisions.push(cmd.html)
    return ok({ saved: true, changed: true, canvas_id: ids.id, version: revisions.length, editor_path: `/canvas/${ids.id}?version=${revisions.length}` })
  }
  const handlers = {
    read_canvas_features: () => ok({ editor: true, media: false, assistant: false }),
    // Keep the new upload off the visible catalog page. The shelf must use its POST receipt,
    // not recover a missing digest from a subsequent list or a pre-populated ready tile.
    canvas_asset_catalog: () => ({ abortSignal: () => ok({ items: [], next: null, can_upload: true }) }),
    canvas_source_library: () => ok({ can_upload: true }),
    canvas_admit_source: (args: CanvasRpcArgs['canvas_admit_source']) => {
      admitted = args
      return ok({ id: args.p_asset_id, name: args.p_name, mime: args.p_mime })
    },
    canvas_workspace_videos: ({ p_asset_ids }: CanvasRpcArgs['canvas_workspace_videos']) => ({ abortSignal: () => {
      const stored = objects.get(key() ?? '')
      return ok(admitted && stored && p_asset_ids.includes(admitted.p_asset_id) ? [{ id: admitted.p_asset_id,
        digest: sha256(stored), bytes: stored.length, mime: admitted.p_mime, object_id: generation, object_version: '1' }] : [])
    } }),
    canvas_snapshot: snapshot,
    canvas_command: command,
  }
  function rpc<K extends keyof typeof handlers>(name: K, args: CanvasRpcArgs[K]) {
    if (!Object.hasOwn(handlers, name) || args.p_site_id !== ids.site) throw Error(`Unexpected RPC: ${name}`)
    const handle = handlers[name] as (args: CanvasRpcArgs[K]) => unknown
    return handle(args)
  }
  const db = { auth: { getUser: () => ok({ user: { id: ids.actor, role: 'authenticated' } }) }, rpc,
    storage: { from(bucket: string) {
      if (bucket !== 'canvas-sources') throw Error('Unexpected bucket')
      return {
        upload(path: string, bytes: Buffer) {
          if (path !== key() || objects.has(path)) throw Error('Unexpected upload')
          objects.set(path, Buffer.from(bytes)); return ok({})
        },
        download(path: string) { return { asStream: () => {
          const stored = objects.get(path)
          return ok(stored ? new Response(new Uint8Array(stored)).body : null)
        } } },
      }
    } },
  }
  return { db, revisions }
}