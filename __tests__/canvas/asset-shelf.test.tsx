import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { CanvasMediaBin } from '@/app/components/canvas/CanvasMediaBin'
import { readPrivatePoster, type CatalogAsset } from '@/app/components/canvas/editor/asset-catalog'

jest.unmock('next/image')
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ actor:'actor', siteId:'site' }) }))
jest.mock('@/app/components/canvas/editor/asset-catalog', () => ({ ...jest.requireActual('@/app/components/canvas/editor/asset-catalog'), readPrivatePoster:jest.fn() }))

const file = (suffix:number, name:string, insertable:boolean, preview:CatalogAsset['preview']):CatalogAsset => ({
  id:`ca000000-0000-4000-8000-${String(suffix).padStart(12,'0')}`, mime:'image/png', kind:'image', name, insertable, preview,
})
const privateFile = file(1,'Brand still',true,{type:'private'})
const libraryFile = file(2,'Summer cover',false,{type:'image',url:'https://db.makinari.com/storage/v1/object/public/assets/site/summer.png'})
const json = (items:CatalogAsset[], next:string|null=null, can_upload=false) => ({ok:true,json:async()=>({items,next,can_upload})}) as Response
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
  fireEvent.click(screen.getByRole('button',{name:'Add asset'}))
  const unavailable=screen.getByRole('dialog',{name:'Add asset'})
  expect(unavailable).toHaveTextContent('File uploads are not enabled')
  expect(within(unavailable).queryByLabelText('Choose a file to upload')).toBeNull()
  fireEvent.keyDown(unavailable,{key:'Escape'})
  expect(cover.querySelector('img')).toHaveAttribute('src',libraryFile.preview?.type==='image'?libraryFile.preview.url:'')
  expect(cover).toHaveAttribute('draggable','false');fireEvent.click(cover); fireEvent.doubleClick(cover)
  expect(select).toHaveBeenCalledWith(libraryFile);expect(insert).not.toHaveBeenCalled();expect(screen.getByRole('status')).toHaveTextContent('verified private copy')
  await waitFor(()=>expect(still.querySelector('img')).toHaveAttribute('src','blob:local-poster'))
  expect(readPrivatePoster).toHaveBeenCalledWith(privateFile.id,'actor','site',expect.any(AbortSignal))
  expect(still).toHaveAttribute('draggable','true');fireEvent.click(still);fireEvent.click(screen.getByRole('button',{name:'Insert at playhead'}));expect(insert).toHaveBeenCalledWith(privateFile)
  unmount();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-poster')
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