import { isAbortError } from '@/lib/supabase/postgrest-error'

export function isTransientAuthLookupError(error: unknown): boolean {
  if (isAbortError(error)) return true
  if (!error || typeof error !== 'object') return false
  const status = Number((error as { status?: unknown }).status)
  if (status >= 500 || status === 408 || status === 429) return true
  const name = `${(error as { name?: unknown }).name || ''}`
  if (name === 'AuthRetryableFetchError' && status === 0) return true
  const message = `${(error as { message?: unknown }).message || ''}`.toLowerCase()
  if (name === 'TypeError' && message.includes('fetch')) return true
  return (
    message.includes('fetch failed') ||
    message.includes('econnreset') ||
    message.includes('etimedout') ||
    message.includes('econnrefused')
  )
}
