import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { CanvasMediaBin } from '@/app/components/canvas/CanvasMediaBin'
import { readPrivatePoster, type CatalogAsset, type CatalogPage } from '@/app/components/canvas/editor/asset-catalog'

jest.unmock('next/image')
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor:'actor', siteId:'site' }) }))
jest.mock('@/app/components/canvas/editor/asset-catalog', () => ({ ...jest.requireActual('@/app/components/canvas/editor/asset-catalog'), readPrivatePoster:jest.fn() }))

const file = (suffix:number, name:string, insertable:boolean, preview:CatalogAsset['preview']):CatalogAsset => ({
  id:`ca000000-0000-4000-8000-${String(suffix).padStart(12,'0')}`, mime:'image/png', kind:'image', name, insertable, preview,
})
const privateFile = file(1,'Brand still',true,{type:'private'})
const libraryFile = file(2,'Summer cover',false,{type:'image',url:'https://db.makinari.com/storage/v1/object/public/assets/site/summer.png'})
const json = (items:CatalogAsset[], next:string|null=null, can_upload=false, upload_block?:CatalogPage['upload_block']) => ({ok:true,json:async()=>({items,next,can_upload,upload_block})}) as Response
const insert = jest.fn(), startDrag = jest.fn(), select = jest.fn()
const bin = (canEdit=true) => <CanvasMediaBin canEdit={canEdit} onInsert={insert} onSelect={select} startDrag={startDrag}/>
beforeAll(()=>{
  Object.assign(URL,{createObjectURL:jest.fn(()=> 'blob:local-poster'),revokeObjectURL:jest.fn()})
  if(!crypto.randomUUID) Object.defineProperty(crypto,'randomUUID',{value:randomUUID})
  if(!AbortSignal.timeout) Object.defineProperty(AbortSignal,'timeout',{value:()=>new AbortController().signal})
})
beforeEach(()=>{jest.clearAllMocks();jest.mocked(fetch).mockReset();jest.mocked(readPrivatePoster).mockResolvedValue(new Blob())})

test('the workspace gallery shows real thumbnails and makes library-only rows browsable but not insertable', async()=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([libraryFile,privateFile]))
  const {unmount}=render(bin())
  const cover=await screen.findByRole('button',{name:libraryFile.name}), still=screen.getByRole('button',{name:privateFile.name})
  expect(screen.queryByRole('button',{name:'Add asset'})).toBeNull()
  expect(screen.getByText('File uploads are unavailable.')).toBeVisible()
  expect(cover.querySelector('img')).toHaveAttribute('src',libraryFile.preview?.type==='image'?libraryFile.preview.url:'')
  expect(cover).toHaveAttribute('draggable','false');fireEvent.click(cover); fireEvent.doubleClick(cover)
  expect(select).toHaveBeenCalledWith(libraryFile);expect(insert).not.toHaveBeenCalled();expect(screen.getByRole('status')).toHaveTextContent('verified private copy')
  await waitFor(()=>expect(still.querySelector('img')).toHaveAttribute('src','blob:local-poster'))
  expect(readPrivatePoster).toHaveBeenCalledWith(privateFile.id,'actor','site',expect.any(AbortSignal))
  expect(still).toHaveAttribute('draggable','true');fireEvent.click(still);fireEvent.click(screen.getByRole('button',{name:'Insert at playhead'}));expect(insert).toHaveBeenCalledWith(privateFile)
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

test.each(['picker','drop'])('the modal uploads via %s through the scoped library flow', async(method)=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([],null,true))
    .mockResolvedValueOnce({ok:true,json:async()=>privateFile} as Response)
    .mockResolvedValueOnce(json([privateFile],null,true))
  const view=render(bin())
  const add=await screen.findByRole('button',{name:'Add asset'})
  fireEvent.click(add)
  const dialog=within(screen.getByRole('dialog',{name:'Add asset'}))
  const upload=new File(['content'],'Brand still.png',{type:'image/png'})
  const zone=dialog.getByRole('button',{name:'Choose a file'})
  if(method==='drop') {
    fireEvent.drop(zone,{dataTransfer:{files:[upload,upload]}})
    expect(dialog.getByRole('alert')).toHaveTextContent('one file at a time')
    fireEvent.drop(zone,{dataTransfer:{files:[upload]}})
  } else {
    const picker=dialog.getByLabelText('Choose a file to upload'), open=jest.spyOn(picker,'click')
    fireEvent.click(zone); expect(open).toHaveBeenCalledTimes(1)
    fireEvent.change(picker,{target:{files:[upload]}})
  }
  expect(await screen.findByRole('button',{name:privateFile.name})).toHaveAttribute('aria-pressed','true')
  expect(fetch).toHaveBeenCalledWith('/api/canvases/library-assets',expect.objectContaining({
    method:'POST',body:upload,headers:expect.objectContaining({'X-Canvas-Expected-Site':'site','X-Canvas-Expected-Actor':'actor'}),
  }))
  view.rerender(bin(false))
  expect(screen.queryByRole('button',{name:'Add asset'})).not.toBeInTheDocument()
})

test('a failed or unsafe preview keeps a type tile; changing pages and searches retires the previous selection', async()=>{
  const external = file(3,'External',false,{type:'image',url:'https://untrusted.test/picture.png'})
  jest.mocked(readPrivatePoster).mockRejectedValue(new Error('Access changed'))
  jest.mocked(fetch).mockResolvedValueOnce(json([privateFile],privateFile.id)).mockResolvedValueOnce(json([external])).mockResolvedValueOnce(json([]))
  render(bin()); const still=await screen.findByRole('button',{name:privateFile.name})
  expect(still.querySelector('img')).toBeNull(); fireEvent.click(still)
  fireEvent.click(screen.getByRole('button',{name:'More assets'}));const next=await screen.findByRole('button',{name:'External'})
  expect(next.querySelector('img')).toBeNull();expect(within(next).getByText('Library only')).toBeVisible();expect(screen.queryByRole('button',{name:'Insert at playhead'})).toBeNull()
  fireEvent.change(screen.getByLabelText('Find assets'),{target:{value:'no match'}})
  expect(await screen.findByText('No matching assets.')).toBeVisible();expect(fetch).toHaveBeenLastCalledWith('/api/canvases/library-assets?query=no+match',expect.objectContaining({credentials:'same-origin'}))
})

test('video-only uploads explain the limit, reject invalid files and preserve the digest on refreshed tiles and drags',async()=>{
  const video={...privateFile,kind:'video',mime:'video/webm',name:'Opening.webm',workspaceVideoDigest:'7'.repeat(64),preview:null} as const
  const page=(items:CatalogAsset[])=>({ok:true,json:async()=>({items,can_upload:true,next:null,video_only:true})}) as Response
  jest.mocked(fetch).mockResolvedValueOnce(page([])).mockResolvedValueOnce({ok:true,json:async()=>video} as Response).mockResolvedValueOnce(page([video]))
  render(bin()); await screen.findByRole('button',{name:'Add asset'})
  function picker(){
    fireEvent.click(screen.getByRole('button',{name:'Add asset'})); const dialog=within(screen.getByRole('dialog'))
    expect(dialog.getByText(/MP4 or WebM video of up to 16 MiB/)).toBeVisible()
    const input=dialog.getByLabelText('Choose a file to upload');expect(input).toHaveAttribute('accept','video/mp4,video/webm,.mp4,.webm')
    return input
  }
  fireEvent.change(picker(),{target:{files:[new File(['x'],'unusable.png',{type:'image/png'})]}})
  expect(fetch).toHaveBeenCalledTimes(1)
  const oversized=new File(['x'],'large.webm',{type:'video/webm'});Object.defineProperty(oversized,'size',{value:16*1048576+1})
  fireEvent.change(picker(),{target:{files:[oversized]}});expect(fetch).toHaveBeenCalledTimes(1)
  picker();fireEvent.drop(screen.getByRole('button',{name:'Choose a file'}),{dataTransfer:{files:[new File(['x'],video.name)]}})
  const tile=await screen.findByRole('button',{name:video.name})
  fireEvent.click(tile);fireEvent.click(screen.getByRole('button',{name:'Insert at playhead'}));expect(insert).toHaveBeenCalledWith(video)
  fireEvent.dragStart(tile,{dataTransfer:{}});expect(startDrag).toHaveBeenCalledWith(expect.anything(),{type:'asset',asset:video})
  expect(readPrivatePoster).not.toHaveBeenCalled()
})

test('a 413 from the upload endpoint asks for a smaller file rather than offering a retry',async()=>{
  jest.mocked(fetch).mockResolvedValueOnce(json([],null,true)).mockResolvedValueOnce({ok:false,status:413} as Response)
  render(bin());fireEvent.click(await screen.findByRole('button',{name:'Add asset'}))
  fireEvent.change(screen.getByLabelText('Choose a file to upload'),{target:{files:[new File(['video'],'Opening.mp4',{type:'video/mp4'})]}})
  expect(await screen.findByText(/too large for the upload endpoint/)).toBeVisible();expect(screen.queryByRole('button',{name:'Retry upload'})).toBeNull()
})