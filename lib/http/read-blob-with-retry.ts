import { cloudRevisionFormat } from '../cloud-file-url'
import { isTransientHttpStatus, parseRetryAfter, retryTransient } from './transient-retry'

class DownloadError extends Error {
  constructor(readonly status: number, readonly retryAfter: number) {
    super(`Download failed (HTTP ${status})`)
  }
}

/** Retry the GET and body transfer together, never the caller's file parsing. */
export async function readBlobWithRetry(url: string, parent: AbortSignal): Promise<Blob> {
  const controller = new AbortController()
  const signal = controller.signal
  const abort = () => controller.abort(parent.reason)
  if (parent.aborted) abort()
  else parent.addEventListener('abort', abort, { once: true })
  const budgetMs = 30_000
  const deadline = Date.now() + budgetMs
  const timeout = new Error('Archive download timed out. Please retry.')
  const timer = setTimeout(() => controller.abort(timeout), budgetMs)
  try {
    return await download(url, signal, deadline)
  } catch (error) {
    throw signal.aborted ? signal.reason : error
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', abort)
  }
}

function download(url: string, signal: AbortSignal, deadline: number): Promise<Blob> {
  let canRetryUnauthorized = cloudRevisionFormat(url) === 'zip'
  return retryTransient(async () => {
    const response = await fetch(url, { signal })
    if (!response.ok) {
      const error = new DownloadError(response.status, parseRetryAfter(response.headers.get('retry-after')))
      await response.body?.cancel()
      throw error
    }
    return response.blob()
  }, {
    signal, deadline,
    shouldRetry: error => {
      if (!(error instanceof DownloadError)) return error instanceof TypeError
      if (error.status === 401 && canRetryUnauthorized) {
        canRetryUnauthorized = false
        return true
      }
      return isTransientHttpStatus(error.status)
    },
    retryAfter: error => error instanceof DownloadError ? error.retryAfter : 0,
  })
}