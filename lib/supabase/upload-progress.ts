type ReportProgress = (percent: number | null) => void

// Storage forwards FormData unchanged. Opt in by body identity so the SDK still
// owns authorization, bucket URLs and response handling for each upload.
const tracked = new WeakMap<FormData, ReportProgress>()

export function trackedUploadBody(file: File, report: ReportProgress) {
  const body = new FormData()
  body.append('cacheControl', '3600')
  body.append('', file)
  tracked.set(body, report)
  return body
}

export const fetchWithUploadProgress: typeof fetch = (input, init) => {
  const body = init?.body
  if (init?.method !== 'POST' || !(body instanceof FormData) || typeof input !== 'string') return fetch(input, init)
  const report = tracked.get(body)
  if (!report) return fetch(input, init)

  return new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', input)
    request.timeout = 120_000
    new Headers(init.headers).forEach((value, name) => request.setRequestHeader(name, value))
    request.upload.onprogress = event => report(event.lengthComputable && event.total > 0
      ? Math.min(100, Math.floor(event.loaded * 100 / event.total)) : null)
    request.upload.onload = () => report(100)
    request.onload = () => {
      if (!request.status) return reject(new Error('No storage response'))
      resolve(new Response(request.responseText || null, {
        status: request.status,
        headers: { 'Content-Type': request.getResponseHeader('Content-Type') || 'application/json' },
      }))
    }
    request.onerror = request.ontimeout = () => reject(new Error('Storage upload failed'))
    request.onabort = () => reject(new DOMException('Upload aborted', 'AbortError'))
    request.send(body)
  })
}