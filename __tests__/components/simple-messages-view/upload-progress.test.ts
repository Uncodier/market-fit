/** @jest-environment node */
import { createClient } from '@supabase/supabase-js'
import { fetchWithUploadProgress, trackedUploadBody } from '@/lib/supabase/upload-progress'

const original = globalThis.XMLHttpRequest
afterEach(() => {
  globalThis.XMLHttpRequest = original
  jest.clearAllMocks()
})

it('receives byte progress through the installed Storage SDK with its authenticated headers and original file', async () => {
  const progress = jest.fn()
  const file = new File(['hello'], 'input.txt', { type: 'text/plain' })
  const body = trackedUploadBody(file, progress)
  const headers = new Headers()
  const send = jest.fn()
  const open = jest.fn()
  const request = {
    open, send, setRequestHeader: headers.set.bind(headers), getResponseHeader: () => 'application/json',
    upload: {} as XMLHttpRequestUpload, status: 200, responseText: JSON.stringify({ Key: 'assets/input.txt', Id: 'saved' }),
  } as unknown as XMLHttpRequest
  globalThis.XMLHttpRequest = jest.fn(() => request) as unknown as typeof XMLHttpRequest
  const client = createClient('https://storage.example.test', 'example-key', {
    accessToken: async () => 'example-user', global: { fetch: fetchWithUploadProgress },
  })
  const result = client.storage.from('assets').upload('input.txt', body, { upsert: false })
  await new Promise(resolve => setImmediate(resolve))
  expect(open).toHaveBeenCalledWith('POST', 'https://storage.example.test/storage/v1/object/assets/input.txt')
  expect(headers.get('authorization')).toBe('Bearer example-user')
  expect(headers.get('x-upsert')).toBe('false')
  expect(send.mock.calls[0][0]).toBe(body)
  expect(body.get('')).toBe(file)
  expect(body.getAll('cacheControl')).toEqual(['3600'])
  request.upload.onprogress!.call(request, { lengthComputable: false } as ProgressEvent)
  request.upload.onprogress!.call(request, { lengthComputable: true, loaded: 1, total: 3 } as ProgressEvent)
  request.upload.onload!.call(request, {} as ProgressEvent)
  expect(progress.mock.calls).toEqual([[null], [33], [100]])
  request.onload!({} as ProgressEvent<XMLHttpRequestEventTarget>)
  await expect(result).resolves.toMatchObject({ data: { path: 'input.txt' }, error: null })
})

it('leaves unrelated requests and ordinary multipart uploads on fetch', async () => {
  const init = { method: 'POST', body: new FormData() }
  await fetchWithUploadProgress('/ordinary', init)
  await fetchWithUploadProgress('/read')
  expect(fetch).toHaveBeenCalledWith('/ordinary', init)
  expect(fetch).toHaveBeenCalledWith('/read', undefined)
})