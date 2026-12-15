import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const receipt = (key: string, id = key) => ({ status: 201, json: async () => ({...copy(id), sourceId:video.id, operationId:key}) }) as Response
const insert = jest.fn(), drag = jest.fn()
const shelf = (canEdit = true) => <CanvasMediaBin onInsert={insert} startDrag={drag} canEdit={canEdit}/>
const button = (name: string) => screen.getByRole('button', { name })
beforeAll(() => { if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID }) })
beforeEach(() => { mockActor = 'actor'; jest.clearAllMocks(); jest.mocked(fetch).mockReset() })

test('a URL-named file keeps a local type tile and never displays the locator in the selected footer', async()=>{
  const url='https://example.test/private/file?token=test-only'
  jest.mocked(fetch).mockResolvedValueOnce({ok:true,json:async()=>({items:[{...video,name:url}],next:null,can_upload:true})} as Response)
  render(shelf())
  const tile=await screen.findByRole('button',{name:'Video'})
  fireEvent.click(tile)
  expect(tile).toHaveAttribute('title','Video · Available to import')
  expect(tile.querySelector('[data-kind="video"] svg')).not.toBeNull()
  expect(within(screen.getByRole('group',{name:'Selected asset'})).getByTitle('Video')).toHaveTextContent('Video')
  expect(document.body.innerHTML).not.toContain('example.test');expect(fetch).toHaveBeenCalledTimes(1)
})

test('import preserves the search and neighboring same-name asset; a fresh catalog can revoke readiness', async()=>{
  const twin={...video,id:randomUUID()}, sourceId=video.id, copyId=randomUUID()
  const browse=(items:unknown[])=>({ok:true,json:async()=>({items,next:null,can_upload:true})}) as Response
  const refresh=Promise.withResolvers<Response>()
  jest.mocked(fetch).mockResolvedValueOnce(browse([])).mockResolvedValueOnce(browse([video,twin]))
    .mockImplementationOnce(async(_url,init)=>receipt(new Headers(init?.headers).get('Idempotency-Key')!,copyId))
    .mockReturnValueOnce(refresh.promise)
  render(shelf());await screen.findByText('No assets in this workspace library yet.')
  fireEvent.change(screen.getByLabelText('Find assets'),{target:{value:'gemini'}})
  const [original,otherTile]=await screen.findAllByRole('button',{name:video.name})
  fireEvent.click(original);fireEvent.click(button('Import and insert'))
  await waitFor(()=>expect(original).toHaveTextContent('Canvas-ready'))
  expect(otherTile).toHaveTextContent('Available to import')
  expect(screen.getAllByRole('button',{name:video.name})).toHaveLength(2)
  expect(screen.getByLabelText('Find assets')).toHaveValue('gemini')
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(4))
  await act(async()=>refresh.resolve(browse([{...video,id:sourceId,importable:undefined},twin])))
  expect(original).toHaveTextContent('Library only');expect(original).toHaveAttribute('draggable','false')
  expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
})

test('imports only on request, retries the same destination and inserts the private playback copy, never the original', async () => {
  let key = ''
  const existingId=randomUUID(), ready={...copy(existingId),sourceId:video.id,insertable:true,preview:null}
  jest.mocked(fetch).mockResolvedValueOnce(page())
    .mockResolvedValueOnce({ status: 503 } as Response)
    .mockImplementationOnce(async (_url, request) => { key = (request!.headers as Record<string, string>)['Idempotency-Key']; return receipt(key,existingId) })
    .mockResolvedValueOnce({ok:true,json:async()=>({items:[ready,other],next:null,can_upload:true})} as Response)
  render(shelf())
  const tile = await screen.findByRole('button', { name: video.name })
  expect(screen.queryByRole('group', { name: 'Selected asset' })).not.toBeInTheDocument()
  expect(tile).toHaveTextContent('Available to import'); expect(tile).toHaveAttribute('draggable', 'false')
  fireEvent.click(tile); fireEvent.doubleClick(tile)
  const footer = within(screen.getByRole('group', { name: 'Selected asset' }))
  expect(footer.getByText(video.name)).toBeVisible()
  expect(footer.getByText(/private copy at the playhead/i)).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(1); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(footer.getByRole('button', { name: 'Import and insert' }))
  expect(await footer.findByRole('alert')).toHaveTextContent('Retry'); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(footer.getByRole('button', { name: 'Import and insert' }))
  await waitFor(() => expect(insert).toHaveBeenCalledWith(copy(existingId)))
  expect(insert).toHaveBeenCalledTimes(1); expect(key).not.toBe(video.id)
  const requests = jest.mocked(fetch).mock.calls.filter(([url]) => url === post)
  expect(requests).toHaveLength(2)
  for (const [, init] of requests) {
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'same-origin', headers: {
      'Idempotency-Key': key, 'X-Canvas-Expected-Actor': 'actor', 'X-Canvas-Expected-Site': 'site',
    } }); expect(init?.body).toBeUndefined()
  }
  expect(await screen.findByRole('button', { name: 'Insert at playhead' })).toBeEnabled()
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(4))
  expect(button(video.name)).toBe(tile);expect(tile).toHaveTextContent('Canvas-ready')
  expect(tile).toHaveAttribute('aria-pressed','true');expect(tile).toHaveAttribute('draggable','true')
  fireEvent.click(button('Insert at playhead'))
  expect(insert).toHaveBeenLastCalledWith(expect.objectContaining(copy(existingId)));expect(fetch).toHaveBeenCalledTimes(4)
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

test.each(['original ID','wrong source','wrong operation'])('a 201 containing the %s is not confirmation of a private copy', async mode => {
  jest.mocked(fetch).mockResolvedValueOnce(page()).mockImplementationOnce(async (_url,req)=>{
    const key=(req!.headers as Record<string,string>)['Idempotency-Key']
    return {status:201,json:async()=>({...copy(mode==='original ID'?video.id:key),sourceId:mode==='wrong source'?other.id:video.id,operationId:mode==='wrong operation'?randomUUID():key})} as Response
  })
  render(shelf()); fireEvent.click(await screen.findByRole('button', { name: video.name })); fireEvent.click(button('Import and insert'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm'); expect(insert).not.toHaveBeenCalled()
  fireEvent.click(button(other.name))
  const footer = within(screen.getByRole('group', { name: 'Selected asset' }))
  expect(footer.getByText(other.name)).toBeVisible(); expect(footer.queryByRole('alert')).toBeNull()
})

test.each(['image', 'wrong kind', 'missing digest', 'unsupported MIME'] as const)('a library image needs its matching private image receipt: %s', async mode => {
  const image = { ...video, id: randomUUID(), name: 'Library still', kind: 'image', mime: 'image' }
  const media = { ok:true, json:async()=>({ items:[image], next:null, can_upload:true, workspace_media_only:true }) } as Response
  let key = ''
  jest.mocked(fetch).mockResolvedValueOnce(media).mockImplementationOnce(async (_url, req) => {
    key = (req!.headers as Record<string,string>)['Idempotency-Key']
    const dto = { id:key, name:image.name, kind:'image', mime:'image/png', workspaceImageDigest:'d'.repeat(64), imageSize:{width:640,height:360} }
    const asset=mode==='wrong kind' ? copy(key) : mode==='missing digest' ? {...dto,workspaceImageDigest:undefined}
      : mode==='unsupported MIME' ? {...dto,mime:'image/svg+xml'} : dto
    return { status:201, json:async()=>({...asset,sourceId:image.id,operationId:key}) } as Response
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