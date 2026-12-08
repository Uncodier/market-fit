import { act, renderHook } from '@testing-library/react'
import { toast } from 'sonner'
import { createAsset, uploadAssetFile } from '@/app/assets/actions'
import { useRecording, type RecordingMode } from '@/app/teleprompter/use-recording'

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }))
jest.mock('@/app/assets/actions', () => ({ createAsset: jest.fn(), uploadAssetFile: jest.fn() }))

class Recorder {
  static latest: Recorder
  state = 'inactive'
  mimeType = 'audio/mp4;codecs=mp4a.40.2'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => Promise<void>) | null = null
  constructor() { Recorder.latest = this }
  start() { this.state = 'recording' }
  stop = jest.fn(() => { this.state = 'inactive' })
  chunk(text: string, type = '') { this.ondataavailable?.({ data: new Blob([text], { type }) }) }
}

const track = { stop: jest.fn() }
const media = { getTracks: () => [track] }
const getUserMedia = jest.fn()
const createURL = jest.fn()
const revokeURL = jest.fn()
const upload = jest.mocked(uploadAssetFile)
let click: jest.SpyInstance
function setup(mode: RecordingMode = 'audio', siteId?: string) {
  return renderHook(() => useRecording(mode, 'Demo', 'script', siteId))
}

beforeEach(() => {
  jest.clearAllMocks()
  getUserMedia.mockResolvedValue(media)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  Object.assign(globalThis, { MediaRecorder: Recorder })
  Object.assign(URL, { createObjectURL: createURL.mockReturnValue('blob:recording'), revokeObjectURL: revokeURL })
  click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers() })

it('starts reading only after capture succeeds, not on permission denial or a duplicate start', async () => {
  const onStarted = jest.fn(() => expect(Recorder.latest.state).toBe('recording'))
  const { result } = renderHook(() => useRecording('video-audio', 'Demo', 'script', undefined, onStarted))
  getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
  await act(result.current.startRecording)
  expect(onStarted).not.toHaveBeenCalled()
  await act(result.current.startRecording)
  await act(result.current.startRecording)
  expect(onStarted).toHaveBeenCalledTimes(1)
})

it('waits for final data, downloads and saves the same actual-format audio file exactly once', async () => {
  jest.useFakeTimers()
  let uploaded!: (result: { path: string }) => void
  upload.mockImplementationOnce(() => new Promise(resolve => { uploaded = resolve }))
  ;(createAsset as jest.Mock).mockResolvedValueOnce({ asset: { id: 'asset' } })
  const { result } = setup('audio', 'site')
  await act(result.current.startRecording)
  expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false })
  expect(result.current.stream).toBe(media)
  expect(result.current.isRecording).toBe(true)
  const recorder = Recorder.latest
  recorder.chunk('abc')
  act(() => { result.current.stopRecording(); result.current.stopRecording() })
  expect(recorder.stop).toHaveBeenCalledTimes(1)
  expect(click).not.toHaveBeenCalled()
  recorder.chunk('de')
  let finished!: Promise<void>
  act(() => { finished = recorder.onstop!() })
  expect(result.current.isRecording).toBe(false)
  expect(result.current.isSaving).toBe(true)
  expect(result.current.stream).toBeNull()
  expect(track.stop).toHaveBeenCalledTimes(1)
  const file = upload.mock.calls[0][0]
  expect(file).toMatchObject({ type: recorder.mimeType, size: 5, name: expect.stringMatching(/^Demo-recording-\d+\.m4a$/) })
  expect(createURL.mock.calls[0][0]).toBe(file)
  await act(result.current.startRecording)
  expect(getUserMedia).toHaveBeenCalledTimes(1)
  await act(async () => { uploaded({ path: 'stored' }); await finished })
  expect(createAsset).toHaveBeenCalledWith(expect.objectContaining({ site_id: 'site', name: file.name,
    file_type: file.type, file_path: 'stored', file_size: 5, tags: ['teleprompter-recording', 'audio', 'script'] }))
  expect(result.current.isSaving).toBe(false)
  expect(click).toHaveBeenCalledTimes(1)
  jest.runOnlyPendingTimers()
  expect(revokeURL).toHaveBeenCalledWith('blob:recording')
})

it.each(['video', 'video-audio'] as const)('preserves microphone selection when retrying %s and downloads without a site', async mode => {
  getUserMedia.mockRejectedValueOnce(new DOMException('unsupported resolution', 'OverconstrainedError'))
  const { result } = setup(mode)
  await act(result.current.startRecording)
  expect(getUserMedia).toHaveBeenNthCalledWith(1, { audio: mode === 'video-audio', video: expect.any(Object) })
  expect(getUserMedia).toHaveBeenNthCalledWith(2, { audio: mode === 'video-audio', video: true })
  const recorder = Recorder.latest
  recorder.mimeType = ''
  act(result.current.stopRecording)
  recorder.chunk('last', 'video/webm')
  await act(async () => { await recorder.onstop!() })
  expect(createURL.mock.calls[0][0]).toMatchObject({ type: 'video/webm', name: expect.stringMatching(/\.webm$/), size: 4 })
  expect(upload).not.toHaveBeenCalled()
  expect(track.stop).toHaveBeenCalledTimes(1)
})

it('keeps the download when upload fails without creating an asset or downloading again', async () => {
  upload.mockResolvedValueOnce({ error: 'Upload failed' })
  const { result } = setup('audio', 'site')
  await act(result.current.startRecording)
  const recorder = Recorder.latest
  act(result.current.stopRecording)
  recorder.chunk('last')
  await act(async () => { await recorder.onstop!() })
  expect(click).toHaveBeenCalledTimes(1)
  expect(createAsset).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledWith('Upload failed')
  expect(result.current.isSaving).toBe(false)
})

it('guards duplicate starts and releases a stream granted after unmount', async () => {
  let grant!: (stream: typeof media) => void
  getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve }))
  const { result, unmount } = setup()
  let pending!: Promise<void>
  act(() => { pending = result.current.startRecording(); void result.current.startRecording() })
  expect(result.current.isStarting).toBe(true)
  expect(getUserMedia).toHaveBeenCalledTimes(1)
  unmount()
  grant(media)
  await pending
  expect(track.stop).toHaveBeenCalledTimes(1)
  expect(click).not.toHaveBeenCalled()
})

it('cleans up failed starts and discards an active recording on unmount', async () => {
  jest.spyOn(Recorder.prototype, 'start').mockImplementationOnce(() => { throw new Error('Device failed') })
  const { result, unmount } = setup()
  await act(result.current.startRecording)
  expect(result.current.isStarting).toBe(false)
  expect(track.stop).toHaveBeenCalledTimes(1)
  await act(result.current.startRecording)
  const recorder = Recorder.latest
  unmount()
  expect(track.stop).toHaveBeenCalledTimes(2)
  expect(recorder.stop).toHaveBeenCalledTimes(1)
  expect(recorder.onstop).toBeNull()
  expect(upload).not.toHaveBeenCalled()
  expect(click).not.toHaveBeenCalled()
})

it('does not retry a denied permission request or save a later empty recording', async () => {
  getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
  const { result } = setup('video', 'site')
  await act(result.current.startRecording)
  expect(getUserMedia).toHaveBeenCalledTimes(1)
  expect(result.current.isStarting).toBe(false)
  await act(result.current.startRecording)
  const recorder = Recorder.latest
  act(result.current.stopRecording)
  recorder.chunk('')
  await act(async () => { await recorder.onstop!() })
  expect(result.current.isRecording).toBe(false)
  expect(track.stop).toHaveBeenCalledTimes(1)
  expect(click).not.toHaveBeenCalled()
  expect(upload).not.toHaveBeenCalled()
})