export class ChatMessageReadCancelled extends Error {}

/** A returning subscriber can reuse the SWR promise even while its aborted transport drains. */
export function createChatMessageRead<T>(read: (signal: AbortSignal) => Promise<T>, onIdle?: () => void) {
  let subscribers = 0
  let pending: Promise<T> | undefined
  let controller: AbortController | undefined
  async function run(): Promise<T> {
    do {
      const current = controller = new AbortController()
      try {
        const data = await read(current.signal)
        if (!current.signal.aborted) return data
      } catch (error) {
        if (!current.signal.aborted) throw error
      }
      // Only our own cleanup abort is obsolete. Service timeouts and SQL errors propagate.
    } while (subscribers > 0)
    throw new ChatMessageReadCancelled()
  }
  return {
    retain() {
      subscribers++
      return () => {
        subscribers--
        // StrictMode releases and immediately reacquires the same subscription.
        void Promise.resolve().then(() => {
          if (subscribers === 0) {
            controller?.abort()
            if (!pending) onIdle?.()
          }
        })
      }
    },
    read() {
      if (pending) return pending
      pending = run().finally(() => {
        pending = undefined
        controller = undefined
        if (!subscribers) onIdle?.()
      })
      return pending
    },
  }
}