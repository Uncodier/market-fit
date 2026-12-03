/** Forward only retry timing, never arbitrary upstream headers or text. */
export function upstreamRetryHeaders(response: Response): Record<string, string> {
  if (response.status !== 429 && response.status !== 503) return {}
  const value = response.headers.get('retry-after')?.trim()
  if (!value) return {}
  if (/^\d{1,15}$/.test(value)) return { 'Retry-After': value }
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toUTCString() === value ? { 'Retry-After': value } : {}
}