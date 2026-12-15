import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { CanvasMediaBin } from '@/app/components/canvas/CanvasMediaBin'

let mockActor = 'actor'
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor: mockActor, siteId: 'site' }) }))
const video = { id: randomUUID(), name: 'gemini_video_1.mp4', kind: 'video', mime: 'video/mp4', insertable: false, importable: true, preview: null }
const other = { ...video, id: randomUUID(), name: 'Other clip' }
const page = (canUpload = true, importable = true) => ({ ok: true, json: async () => ({
  items: [{ ...video, importable: importable || undefined }, other], next: null, can_upload: canUpload, video_only:true,
}) }) as Response
const post = `/api/canvases/library-assets/${video.id}/import`
const copy = (key: string) => ({ id: key, name: video.name, mime: 'video/mp4', kind: 'video', workspaceVideoDigest:'f'.repeat(64) })
const receipt = (key: string) => ({ status: 201, json: async () => copy(key) }) as Response
const insert = jest.fn(), drag = jest.fn()
const shelf = (canEdit = true) => <CanvasMediaBin onInsert={insert} startDrag={drag} canEdit={canEdit}/>
const button = (name: string) => screen.getByRole('button', { name })
beforeAll(() => { if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID }) })
beforeEach(() => { mockActor = 'actor'; jest.clearAllMocks(); jest.mocked(fetch).mockReset() })

test('imports only on request, retries the same destination and inserts the private playback copy, never the original', async () => {
  let key = ''
  jest.mocked(fetch).mockResolvedValueOnce(page())
    .mockResolvedValueOnce({ status: 503 } as Response)
    .mockImplementationOnce(async (_url, request) => { key = (request!.headers as Record<string, string>)['Idempotency-Key']; return receipt(key) })
    .mockResolvedValueOnce(page())
  render(shelf())
  const tile = await screen.findByRole('button', { name: video.name })
  expect(tile).toHaveTextContent('Available to import'); expect(tile).toHaveAttribute('draggable', 'false')
  fireEvent.click(tile); fireEvent.doubleClick(tile)
  expect(fetch).toHaveBeenCalledTimes(1); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(button('Import and insert'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Retry'); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(button('Import and insert'))
  await waitFor(() => expect(insert).toHaveBeenCalledWith(copy(key)))
  expect(insert).toHaveBeenCalledTimes(1); expect(key).not.toBe(video.id)
  const requests = jest.mocked(fetch).mock.calls.filter(([url]) => url === post)
  expect(requests).toHaveLength(2)
  for (const [, init] of requests) {
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'same-origin', headers: {
      'Idempotency-Key': key, 'X-Canvas-Expected-Actor': 'actor', 'X-Canvas-Expected-Site': 'site',
    } }); expect(init?.body).toBeUndefined()
  }
  expect(await screen.findByRole('button', { name: 'Insert at playhead' })).toBeEnabled()
})

test.each(['selection', 'actor', 'edit permission'] as const)('a late import cannot insert after a change of %s', async change => {
  let finish!: () => void
  jest.mocked(fetch).mockResolvedValueOnce(page()).mockImplementationOnce((_url, req) => new Promise(resolve => {
    finish = () => resolve(receipt((req!.headers as Record<string, string>)['Idempotency-Key']))
  })).mockResolvedValue(page())
  const view = render(shelf())
  fireEvent.click(await screen.findByRole('button', { name: video.name })); fireEvent.click(button('Import and insert'))
  expect(button('Importing video…')).toBeDisabled()
  if (change === 'selection') fireEvent.click(button(other.name))
  else { if (change === 'actor') mockActor = 'another'; view.rerender(shelf(change !== 'edit permission')) }
  await act(async () => finish())
  expect(insert).not.toHaveBeenCalled(); expect(jest.mocked(fetch).mock.calls[1][1]?.signal?.aborted).toBe(true)
})

test.each([[false, true, true], [true, false, true], [true, true, false]])('edit=%s uploads=%s importable=%s never promotes an ineligible tile', async (edit, uploads, importable) => {
  jest.mocked(fetch).mockResolvedValueOnce(page(uploads, importable))
  render(shelf(edit)); fireEvent.click(await screen.findByRole('button', { name: video.name }))
  expect(screen.queryByRole('button', { name: 'Import and insert' })).toBeNull()
  expect(button(video.name)).toHaveAttribute('draggable', 'false'); expect(fetch).toHaveBeenCalledTimes(1)
})

test('a 201 containing the original ID is not confirmation of a private copy', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(page()).mockResolvedValueOnce(receipt(video.id))
  render(shelf()); fireEvent.click(await screen.findByRole('button', { name: video.name })); fireEvent.click(button('Import and insert'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm'); expect(insert).not.toHaveBeenCalled()
})

test.each(['image', 'wrong kind', 'missing digest', 'unsupported MIME'] as const)('a library image needs its matching private image receipt: %s', async mode => {
  const image = { ...video, id: randomUUID(), name: 'Library still', kind: 'image', mime: 'image' }
  const media = { ok:true, json:async()=>({ items:[image], next:null, can_upload:true, workspace_media_only:true }) } as Response
  let key = ''
  jest.mocked(fetch).mockResolvedValueOnce(media).mockImplementationOnce(async (_url, req) => {
    key = (req!.headers as Record<string,string>)['Idempotency-Key']
    const dto = { id:key, name:image.name, kind:'image', mime:'image/png', workspaceImageDigest:'d'.repeat(64), imageSize:{width:640,height:360} }
    return { status:201, json:async()=> mode==='wrong kind' ? copy(key) : mode==='missing digest' ? {...dto,workspaceImageDigest:undefined}
      : mode==='unsupported MIME' ? {...dto,mime:'image/svg+xml'} : dto } as Response
  }).mockResolvedValue(media)
  render(shelf())
  const tile=await screen.findByRole('button',{name:image.name})
  expect(tile).toHaveTextContent('Available to import'); fireEvent.click(tile)
  expect(fetch).toHaveBeenCalledTimes(1); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(button('Import and insert'))
  if(mode==='image') {
    await waitFor(()=>expect(insert).toHaveBeenCalledWith({id:key,name:image.name,kind:'image',mime:'image/png',workspaceImageDigest:'d'.repeat(64),imageSize:{width:640,height:360}}))
    expect(key).not.toBe(image.id); expect(insert).toHaveBeenCalledTimes(1)
  } else {
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm');expect(insert).not.toHaveBeenCalled()
  }
})