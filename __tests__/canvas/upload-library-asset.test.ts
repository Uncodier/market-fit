import { uploadLibraryAsset } from '@/app/components/canvas/editor/upload-library-asset'

const key = 'da000001-0000-4000-8000-000000000007'
const file = new File(['video'], 'Demo clip.webm', { type: 'video/webm' })
const receipt = { id: key, kind: 'video', mime: file.type, name: file.name, workspaceVideoDigest: 'a'.repeat(64) }
const endpoint = new URL('/api/canvases/library-assets', window.location.origin).href

function setup() {
  const xhr = {
    open: jest.fn(), setRequestHeader: jest.fn(), send: jest.fn(), abort: jest.fn(),
    response: receipt as unknown, responseURL: endpoint, status: 201, responseType: '', timeout: 0,
    upload: { onprogress: (event: { loaded: number; total: number; lengthComputable: boolean }) => { void event }, onload: () => {} },
    onload: () => {}, onerror: () => {}, ontimeout: () => {}, onabort: () => {}, onloadend: () => {},
  }
  xhr.abort.mockImplementation(() => { xhr.onabort(); xhr.onloadend() })
  jest.spyOn(window, 'XMLHttpRequest').mockImplementation(() => xhr as unknown as XMLHttpRequest)
  const controller = new AbortController(), onProgress = jest.fn()
  const start = () => uploadLibraryAsset(file, { actor:'actor', site:'site', key, signal:controller.signal, onProgress })
  return { xhr, controller, onProgress, start }
}
afterEach(() => jest.restoreAllMocks())

test('reports transferred bytes and waits for the matching 201 receipt after the request body finishes', async () => {
  const { xhr, start, onProgress, controller } = setup()
  const complete = jest.fn(), upload = start().then(complete)
  expect(xhr.open).toHaveBeenCalledWith('POST', endpoint)
  expect(xhr.send).toHaveBeenCalledWith(file); expect(xhr.timeout).toBe(120_000)
  expect(Object.fromEntries(xhr.setRequestHeader.mock.calls)).toEqual({
    'Content-Type':file.type,'X-Canvas-Filename':'Demo%20clip.webm','Idempotency-Key':key,
    'X-Canvas-Expected-Actor':'actor','X-Canvas-Expected-Site':'site','X-Canvas-Image-Mode':'workspace',
  })
  xhr.upload.onprogress({loaded:1,total:4,lengthComputable:true})
  xhr.upload.onprogress({loaded:2,total:0,lengthComputable:false})
  xhr.upload.onload()
  expect(onProgress.mock.calls).toEqual([[25],[null],[100]])
  await Promise.resolve(); expect(complete).not.toHaveBeenCalled()
  xhr.onload(); xhr.onloadend(); await upload
  expect(complete).toHaveBeenCalledWith(receipt)
  controller.abort(); expect(xhr.abort).not.toHaveBeenCalled()
})

test.each(['wrong id','wrong response URL','invalid DTO','HTTP error','timeout','network error'])('does not confirm an upload on %s', async mode => {
  const { xhr, start } = setup(), upload = start()
  if(mode==='wrong id') xhr.response={...receipt,id:'da000001-0000-4000-8000-000000000008'}
  if(mode==='wrong response URL') xhr.responseURL=endpoint+'/other'
  if(mode==='invalid DTO') xhr.response=null
  if(mode==='HTTP error') xhr.status=413
  if(mode==='timeout') xhr.ontimeout(); else if(mode==='network error') xhr.onerror(); else xhr.onload()
  xhr.onloadend()
  await expect(upload).rejects.toMatchObject({status:['timeout','network error'].includes(mode)?0:xhr.status})
})

test('aborts the scoped request when the owner unmounts and never starts an already aborted upload',async()=>{
  const { xhr, start, controller }=setup(), upload=start()
  controller.abort(); await expect(upload).rejects.toMatchObject({name:'AbortError'})
  await expect(start()).rejects.toMatchObject({name:'AbortError'}); expect(xhr.send).toHaveBeenCalledTimes(1)
})