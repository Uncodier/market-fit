import type { FrameAssetScope } from './frame-assets'

type ReadResult = { mime: string; raw: Uint8Array } | null
type PendingRead = { controller: AbortController; readers: number; result: Promise<ReadResult> }

/** Owned by one mounted editor. Share only pending reads, not an authorization or a completed response. */
export function createSharedFrameVideoReader({ actorId, siteId, canvasId, version }: FrameAssetScope) {
  const session = new AbortController()
  const pending = new Map<string, PendingRead>()
  const matches = (scope: FrameAssetScope) => !session.signal.aborted && scope.actorId === actorId &&
    scope.siteId === siteId && scope.canvasId === canvasId && scope.version === version

  async function read(scope: FrameAssetScope, path: string, limit: number, signal: AbortSignal,
    fetchBytes: (signal: AbortSignal) => Promise<ReadResult>): Promise<ReadResult> {
    if (!matches(scope) || signal.aborted) return null
    // A stream limited by a projection's remaining budget cannot stand in for a differently bounded read.
    const key = `${path}:${limit}`
    let current = pending.get(key)
    if (!current) {
      const controller = new AbortController()
      const entry: PendingRead = { controller, readers: 0,
        result: fetchBytes(AbortSignal.any([session.signal, controller.signal])).finally(() => {
          if (pending.get(key) === entry) pending.delete(key)
        }) }
      pending.set(key, entry)
      current = entry
    }
    const entry = current
    entry.readers++
    let released = false
    function release() {
      if (released) return
      released = true
      if (--entry.readers === 0 && pending.get(key) === entry) {
        pending.delete(key)
        entry.controller.abort()
      }
    }
    signal.addEventListener('abort', release, { once: true })
    try {
      const result = await entry.result
      return !signal.aborted && matches(scope) ? result : null
    } finally {
      signal.removeEventListener('abort', release)
      release()
    }
  }

  return { read, matches, signal: session.signal, dispose() { session.abort(); pending.clear() } }
}

export type SharedFrameVideoReader = ReturnType<typeof createSharedFrameVideoReader>