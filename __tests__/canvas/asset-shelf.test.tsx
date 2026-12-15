import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { CanvasMediaBin } from '@/app/components/canvas/CanvasMediaBin'
import { readPrivatePoster, type CatalogAsset, type CatalogPage } from '@/app/components/canvas/editor/asset-catalog'
import { AssetUploadError, uploadLibraryAsset } from '@/app/components/canvas/editor/upload-library-asset'

jest.unmock('next/image')
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor:'actor', siteId:'site' }) }))
jest.mock('@/app/components/canvas/editor/asset-catalog', () => ({ ...jest.requireActual('@/app/components/canvas/editor/asset-catalog'), readPrivatePoster:jest.fn() }))
jest.mock('@/app/components/canvas/editor/upload-library-asset', () => ({
  ...jest.requireActual('@/app/components/canvas/editor/upload-library-asset'), uploadLibraryAsset: jest.fn(),
}))

const file = (suffix:number, name:string, insertable:boolean, preview:CatalogAsset['preview']):CatalogAsset => ({
  id:`ca000000-0000-4000-8000-${String(suffix).padStart(12,'0')}`, mime:'image/png', kind:'image', name, insertable, preview,
})
const privateFile = file(1,'Brand still',true,{type:'private'})
const libraryFile = file(2,'Summer cover',false,{type:'image',url:'https://db.makinari.com/storage/v1/object/public/assets/site/summer.png'})
const json = (items:CatalogAsset[], next:string|null=null, can_upload=false, upload_block?:CatalogPage['upload_block']) => ({ok:true,json:async()=>({items,next,can_upload,upload_block})}) as Response
const insert = jest.fn(), startDrag = jest.fn(), select = jest.fn()
const bin = (canEdit=true) => <CanvasMediaBin canEdit={canEdit} onInsert={insert} onSelect={select} startDrag={startDrag}/>
const upload = jest.mocked(uploadLibraryAsset)
async function openDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add asset' }))
  return within(screen.getByRole('dialog', { name: 'Add asset' }))
}
function choose(dialog: ReturnType<typeof within>, file: File) {
  fireEvent.change(dialog.getByLabelText('Choose a file to upload'), { target: { files: [file] } })
}
beforeAll(()=>{
  Object.assign(URL,{createObjectURL:jest.fn(()=> 'blob:local-poster'),revokeObjectURL:jest.fn()})
  if(!crypto.randomUUID) Object.defineProperty(crypto,'randomUUID',{value:randomUUID})
  if(!AbortSignal.timeout) Object.defineProperty(AbortSignal,'timeout',{value:()=>new AbortController().signal})
})
beforeEach(()=>{jest.clearAllMocks();upload.mockReset();jest.mocked(fetch).mockReset();jest.mocked(readPrivatePoster).mockResolvedValue(new Blob())})

test('the workspace gallery shows real thumbnails and makes library-only rows browsable but not insertable', async()=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([libraryFile,privateFile]))
  const {unmount}=render(bin())
  const cover=await screen.findByRole('button',{name:libraryFile.name}), still=screen.getByRole('button',{name:privateFile.name})
  expect(screen.queryByRole('button',{name:'Add asset'})).toBeNull()
  expect(screen.getByText('File uploads are unavailable.')).toBeVisible()
  expect(cover.querySelector('img')).toHaveAttribute('src',libraryFile.preview?.type==='image'?libraryFile.preview.url:'')
  expect(cover).toHaveAttribute('draggable','false');fireEvent.click(cover); fireEvent.doubleClick(cover)
  const footer=within(screen.getByRole('group',{name:'Selected asset'}))
  expect(select).toHaveBeenCalledWith(libraryFile);expect(insert).not.toHaveBeenCalled();expect(footer.getByRole('status')).toHaveTextContent('verified private copy')
  await waitFor(()=>expect(still.querySelector('img')).toHaveAttribute('src','blob:local-poster'))
  expect(readPrivatePoster).toHaveBeenCalledWith(privateFile.id,'actor','site',expect.any(AbortSignal))
  expect(still).toHaveAttribute('draggable','true');fireEvent.click(still);expect(footer.getByText(privateFile.name)).toBeVisible()
  fireEvent.click(footer.getByRole('button',{name:'Insert at playhead'}));expect(insert).toHaveBeenCalledWith(privateFile)
  unmount();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-poster')
})

test.each([
  ['uploads_disabled', 'Canvas file uploads are disabled on this deployment.'],
  ['permission_denied', 'You don’t have permission to upload assets. Contact your workspace admin.'],
] as const)('explains %s without offering an unusable upload action', async(reason, message)=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([],null,false,reason))
  render(bin())
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.queryByRole('button',{name:'Add asset'})).toBeNull()
  expect(screen.queryByLabelText('Choose a file to upload')).toBeNull()
})

test('shows the shelf skeleton while loading and retrying, but not for an error or an empty library', async()=>{
  jest.mocked(fetch).mockResolvedValueOnce({ok:false,status:403} as Response).mockResolvedValueOnce(json([]))
  render(bin())
  const loading = () => screen.queryByRole('status',{name:'Loading assets'})
  expect(loading()).toBeVisible()
  expect(screen.getByLabelText('Find assets')).toBeEnabled()
  expect(screen.queryByText('No assets in this workspace library yet.')).toBeNull()
  expect(await screen.findByRole('alert')).toHaveTextContent('Asset library access denied.')
  expect(loading()).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  expect(loading()).toBeVisible()
  expect(await screen.findByText('No assets in this workspace library yet.')).toBeVisible()
  expect(loading()).toBeNull()
})

test.each(['picker','drop'])('the modal stages one file via %s and only uploads on Confirm', async(method)=>{
  const image = new File(['content'], 'Brand still.png', { type: 'image/png' })
  upload.mockImplementationOnce(async (file, { key }) => ({ id:key, name:file.name, mime:file.type, kind:'image' }))
  jest.mocked(fetch).mockResolvedValue(json([],null,true))
  const view = render(bin()), dialog = await openDialog()
  const zone = dialog.getByRole('button',{name:'Choose a file'})
  const confirm = dialog.getByRole('button',{name:'Confirm'})
  expect(confirm).toBeDisabled()
  if (method === 'drop') {
    fireEvent.drop(zone,{dataTransfer:{files:[image,image]}})
    expect(dialog.getByRole('alert')).toHaveTextContent('one file at a time')
    expect(confirm).toBeDisabled()
    fireEvent.drop(zone,{dataTransfer:{files:[image]}})
  } else {
    const open = jest.spyOn(dialog.getByLabelText('Choose a file to upload'),'click')
    fireEvent.click(zone); expect(open).toHaveBeenCalledTimes(1)
    fireEvent.click(dialog.getByRole('button',{name:'Select file'})); expect(open).toHaveBeenCalledTimes(2)
    choose(dialog, image)
  }
  expect(dialog.getByText(image.name)).toBeVisible()
  expect(confirm).toBeEnabled()
  expect(upload).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
  fireEvent.click(confirm)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByRole('button',{name:image.name, pressed:true})).toBeVisible()
  expect(upload).toHaveBeenCalledTimes(1)
  expect(upload).toHaveBeenCalledWith(image, expect.objectContaining({
    actor:'actor', site:'site', key:expect.any(String), signal:expect.any(AbortSignal), onProgress:expect.any(Function),
  }))
  view.rerender(bin(false))
  expect(screen.queryByRole('button',{name:'Add asset'})).not.toBeInTheDocument()
})

test.each(['Close', 'Escape'])('%s discards the staged file without uploading', async dismissal => {
  jest.mocked(fetch).mockResolvedValueOnce(json([], null, true))
  render(bin())
  const dialog = await openDialog(), image = new File(['x'], 'Discard me.png', { type: 'image/png' })
  choose(dialog, image)
  expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  if (dismissal === 'Escape') fireEvent.keyDown(document, { key: 'Escape' })
  else fireEvent.click(dialog.getByRole('button', { name: /close/i }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const reopened = await openDialog()
  expect(reopened.queryByText(image.name)).toBeNull()
  expect(reopened.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  expect(upload).not.toHaveBeenCalled()
})

test('a failed or unsafe preview keeps a type tile; changing pages and searches retires the previous selection', async()=>{
  const external = file(3,'External',false,{type:'image',url:'https://untrusted.test/picture.png'})
  jest.mocked(readPrivatePoster).mockRejectedValue(new Error('Access changed'))
  jest.mocked(fetch).mockResolvedValueOnce(json([privateFile],privateFile.id)).mockResolvedValueOnce(json([external])).mockResolvedValueOnce(json([]))
  render(bin()); const still=await screen.findByRole('button',{name:privateFile.name})
  expect(still.querySelector('img')).toBeNull(); fireEvent.click(still)
  fireEvent.click(screen.getByRole('button',{name:'More assets'}));const next=await screen.findByRole('button',{name:'External'})
  expect(screen.queryByRole('group',{name:'Selected asset'})).not.toBeInTheDocument()
  expect(next.querySelector('img')).toBeNull();expect(within(next).getByText('Library only')).toBeVisible();expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
  fireEvent.change(screen.getByLabelText('Find assets'),{target:{value:'no match'}})
  expect(await screen.findByText('No matching assets.')).toBeVisible();expect(fetch).toHaveBeenLastCalledWith('/api/canvases/library-assets?query=no+match',expect.objectContaining({credentials:'same-origin'}))
})

test('video-only validation stays in the modal and disables Confirm until a compatible file is staged',async()=>{
  jest.mocked(fetch).mockResolvedValueOnce({ok:true,json:async()=>({items:[],can_upload:true,next:null,video_only:true})} as Response)
  render(bin()); const dialog = await openDialog(), confirm = dialog.getByRole('button', { name:'Confirm' })
  expect(dialog.getByText(/MP4 or WebM video of up to 16 MiB/)).toBeVisible()
  expect(dialog.getByLabelText('Choose a file to upload')).toHaveAttribute('accept','video/mp4,video/webm,.mp4,.webm')
  const oversized=new File(['x'],'large.webm',{type:'video/webm'});Object.defineProperty(oversized,'size',{value:16*1048576+1})
  for (const invalid of [new File(['x'],'unusable.png',{type:'image/png'}), oversized]) {
    choose(dialog, invalid)
    expect(dialog.getByRole('alert')).toHaveTextContent(/MP4 or WebM video of up to 16 MiB/)
    expect(confirm).toBeDisabled()
  }
  expect(upload).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
  fireEvent.drop(dialog.getByRole('button',{name:'Choose a file'}),{dataTransfer:{files:[new File(['x'],'Opening.webm')]}})
  expect(dialog.queryByRole('alert')).toBeNull()
  expect(confirm).toBeEnabled()
  expect(upload).not.toHaveBeenCalled()
})

test('the ordinary workspace uploader accepts static images and videos but not unsupported files', async()=>{
  jest.mocked(fetch).mockResolvedValueOnce({ok:true,json:async()=>({items:[],can_upload:true,next:null,workspace_media_only:true})} as Response)
  render(bin()); const dialog=await openDialog(), confirm=dialog.getByRole('button',{name:'Confirm'})
  expect(dialog.getByLabelText('Choose a file to upload').getAttribute('accept')).toContain('image/webp')
  for(const image of [new File(['png'],'still.PNG'),new File(['jpeg'],'still',{type:'image/jpeg'}),new File(['webp'],'still.webp',{type:'image/webp'})]){
    choose(dialog,image);expect(confirm).toBeEnabled();expect(dialog.queryByRole('alert')).toBeNull()
  }
  const large=new File(['x'],'big.png',{type:'image/png'});Object.defineProperty(large,'size',{value:8*1048576+1})
  for(const invalid of [large,new File(['svg'],'vector.svg',{type:'image/svg+xml'}),new File(['pdf'],'notes.pdf')]){
    choose(dialog,invalid);expect(confirm).toBeDisabled();expect(dialog.getByRole('alert')).toHaveTextContent('8 MiB')
  }
  choose(dialog,new File(['clip'],'clip.webm',{type:'video/webm'}));expect(confirm).toBeEnabled();expect(upload).not.toHaveBeenCalled()
})

test('progress and finalizing keep the tile inert until its receipt, then refresh yields a single ready video with its digest',async()=>{
  const video = new File(['x'], 'Opening.webm', {type:'video/webm'})
  const dto = {name:video.name, mime:video.type, kind:'video', workspaceVideoDigest:'7'.repeat(64)} as const
  let finish!: (asset: Awaited<ReturnType<typeof uploadLibraryAsset>>) => void
  upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  jest.mocked(fetch).mockResolvedValueOnce(json([],null,true))
  render(bin()); const dialog = await openDialog()
  choose(dialog, video); fireEvent.click(dialog.getByRole('button',{name:'Confirm'}))
  const progress = screen.getByRole('progressbar', { name:`Upload progress for ${video.name}` })
  const pending = screen.getByText(video.name)
  expect(pending).toBeVisible()
  expect(pending.closest('[draggable="true"]')).toBeNull()
  fireEvent.doubleClick(pending); fireEvent.dragStart(pending, {dataTransfer:{}})
  expect(startDrag).not.toHaveBeenCalled(); expect(insert).not.toHaveBeenCalled()
  expect(screen.getByRole('button',{name:'Add asset'})).toBeDisabled()
  const {key, onProgress} = upload.mock.calls[0][1]
  act(() => onProgress(null)); expect(progress).not.toHaveAttribute('aria-valuenow')
  act(() => onProgress(37)); expect(progress).toHaveAttribute('aria-valuenow', '37')
  act(() => onProgress(100)); expect(screen.getByText('Finalizing…')).toBeVisible()
  expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
  expect(select).not.toHaveBeenCalled()

  const receipt = {...dto, id:key, videoSize:{width:48,height:80}}, ready = {...receipt, insertable:true, preview:null}
  jest.mocked(fetch).mockResolvedValueOnce(json([{...dto,id:key,insertable:true,preview:null}, libraryFile],null,true))
  await act(async () => finish(receipt))
  await screen.findByRole('button',{name:libraryFile.name}) // The catalog refresh includes the receipt ID.
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('Finalizing…')).toBeNull()
  const tile=screen.getByRole('button',{name:video.name})
  expect(tile).toHaveAttribute('aria-pressed','true'); expect(tile).toHaveAttribute('draggable','true')
  expect(tile).toHaveTextContent('Canvas-ready')
  fireEvent.click(tile);fireEvent.click(screen.getByRole('button',{name:'Insert at playhead'}));expect(insert).toHaveBeenCalledWith(ready)
  fireEvent.dragStart(tile,{dataTransfer:{}});expect(startDrag).toHaveBeenCalledWith(expect.anything(),{type:'asset',asset:ready})
  expect(readPrivatePoster).not.toHaveBeenCalled()
})

test('retry uses the original file and key and replaces the failed tile with one ready asset', async () => {
  const image = new File(['content'], 'Retry me.png', { type:'image/png' })
  jest.mocked(fetch).mockResolvedValue(json([], null, true))
  upload.mockRejectedValueOnce(new AssetUploadError(503))
    .mockImplementationOnce(async (file, {key}) => ({id:key, name:file.name, mime:file.type, kind:'image'}))
  render(bin()); const dialog = await openDialog()
  choose(dialog, image); fireEvent.click(dialog.getByRole('button', {name:'Confirm'}))
  const retry = await screen.findByRole('button', {name:'Retry upload'})
  expect(screen.getByText(image.name)).toBeVisible()
  expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
  fireEvent.click(retry)
  expect(await screen.findByRole('button',{name:image.name, pressed:true})).toHaveAttribute('draggable', 'true')
  expect(screen.queryByRole('button',{name:'Retry upload'})).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(upload).toHaveBeenCalledTimes(2)
  const [[first, {key}], [second, retryOptions]] = upload.mock.calls
  expect(first).toBe(image); expect(second).toBe(first)
  expect(key).toBeTruthy(); expect(retryOptions.key).toBe(key)
  expect(select).toHaveBeenCalledTimes(1); expect(insert).not.toHaveBeenCalled()
})

test('a 413 from the upload endpoint asks for a smaller file rather than offering a retry',async()=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([],null,true)); upload.mockRejectedValueOnce(new AssetUploadError(413))
  render(bin()); const dialog = await openDialog()
  choose(dialog, new File(['video'],'Opening.mp4',{type:'video/mp4'})); fireEvent.click(dialog.getByRole('button', { name:'Confirm' }))
  expect(await screen.findByText(/too large for the upload endpoint/)).toBeVisible();expect(screen.queryByRole('button',{name:'Retry upload'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
  expect(screen.getByRole('button',{name:'Add asset'})).toBeEnabled()
  expect(upload).toHaveBeenCalledTimes(1)
})