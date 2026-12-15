import { retryGetResponse } from "@/lib/http/retry-get-response"

/** Bound browser waits without relying on AbortSignal.any/timeout support. Never retry mutations. */
export async function openRouterRequest(url: string, init: RequestInit = {}, timeoutMs = 35_000): Promise<Response> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (init.signal?.aborted) controller.abort()
  else init.signal?.addEventListener("abort", abort, { once: true })
  const timeout = setTimeout(abort, timeoutMs)
  try {
    const request = () => fetch(url, { ...init, signal: controller.signal })
    if ((init.method ?? "GET") === "GET" && init.body == null) {
      return await retryGetResponse(request, { signal: controller.signal, deadline: Date.now() + timeoutMs, maxRetries: 1 })
    }
    return await request()
  } finally {
    clearTimeout(timeout)
    init.signal?.removeEventListener("abort", abort)
  }
}