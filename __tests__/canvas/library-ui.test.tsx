import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { LibraryShell } from './library-shell'
import { useRouter } from 'next/navigation'
import { CanvasCollection } from '@/app/canvas/CanvasCollection'
import '@testing-library/jest-dom'
import { CanvasBrowser } from '@/app/components/canvas/library/CanvasBrowser'
import { CanvasProjectForm } from '@/app/components/canvas/library/CanvasProjectForm'
import { Dialog, DialogContent } from '@/app/components/ui/dialog'
import { CanvasUnknownOutcomeError } from '@/lib/canvas/transport'

const mockApi = { listCanvases: jest.fn(), createCanvas: jest.fn(), cloneCanvas: jest.fn(), getCanvasOperation: jest.fn() }
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => mockApi }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({actor:'actorA',siteId:'siteA'}) }))
const id='550e8400-e29b-41d4-a716-446655440000'
const receipt = { saved:true, changed:true, canvas_id:id, version:1, editor_path:`/canvas/${id}?version=1` }
const policy = {create:true,edit:true,delete:false}
beforeEach(() => {
  Object.values(mockApi).forEach(mock => mock.mockReset()); sessionStorage.clear()
  window.matchMedia = jest.fn().mockImplementation(query => ({ matches: query.includes('prefers-reduced-motion'), media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn() }))
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => id })
})

test('never renders an old query or failed read as the new search results', async () => {
  let finish!: (v: unknown) => void
  mockApi.listCanvases.mockImplementationOnce(() => new Promise(r=>{finish=r})).mockRejectedValueOnce(new Error('transport'))
  render(<CanvasBrowser onChoose={jest.fn()} onAction={jest.fn()} />, { wrapper: LibraryShell })
  await waitFor(()=>expect(mockApi.listCanvases).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', {name:'Search canvases'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Search canvases'}),{target:{value:'Second'}})
  await act(async()=>finish({items:[{id,title:'Old result',head_version:1}],next_cursor:null,permissions:policy}))
  await screen.findByRole('alert')
  expect(screen.queryByText('Old result')).not.toBeInTheDocument()
  expect(screen.queryByText('No matching canvases')).not.toBeInTheDocument()
})

test('creates from the empty collection shell and opens the editor identified by the receipt', async () => {
  const push = jest.fn()
  jest.mocked(useRouter).mockReturnValue({ bfcacheId: 'canvas-library', push, back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), replace: jest.fn(), prefetch: jest.fn() })
  mockApi.listCanvases.mockResolvedValue({items:[], next_cursor:null, permissions:policy})
  mockApi.createCanvas.mockResolvedValue(receipt)
  render(<CanvasCollection />, { wrapper: LibraryShell })
  const shell = screen.getByRole('banner')
  expect(shell.querySelector('#page-primary-list-state')).toBeEmptyDOMElement()
  const heading = await screen.findByRole('heading', {name:'No canvases yet'})
  expect(heading.closest('[data-empty-state]')).toHaveAttribute('data-empty-state', 'fancy')
  expect(heading.closest('[data-empty-state]')?.querySelector('button')).toBeNull()
  fireEvent.click(await within(shell).findByRole('button', {name:'New Canvas'}))
  expect(shell.querySelector('[data-topbar-list-state="empty"]')).toBeInTheDocument()
  const form = within(screen.getByRole('dialog', {name:'Create Canvas'}))
  fireEvent.change(form.getByLabelText('Title'), {target:{value:'Spring'}})
  fireEvent.click(form.getByRole('button', {name:'Create Canvas'}))
  await waitFor(() => expect(push).toHaveBeenCalledWith(`/canvas/${id}`))
  expect(mockApi.createCanvas).toHaveBeenCalledTimes(1)
  expect(mockApi.createCanvas).toHaveBeenCalledWith(expect.objectContaining({title:'Spring'}), expect.any(String))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('switching to the picker removes shell actions and list state but retains inline create and versioned choices', async () => {
  mockApi.listCanvases.mockResolvedValue({items:[{id,title:'Launch',head_version:4,width:1080,height:1920,duration_ms:5000,updated_at:'2026-01-01T00:00:00Z',archived_at:null}],next_cursor:null,permissions:policy})
  const choose = jest.fn(), action = jest.fn()
  const view = render(<CanvasBrowser onChoose={choose} onAction={action} />, { wrapper: LibraryShell })
  const shell = screen.getByRole('banner'), content = within(screen.getByRole('main'))
  await within(shell).findByRole('button', {name:'New Canvas'})
  expect(content.queryByRole('button', {name:'New Canvas'})).toBeNull()
  expect(shell.querySelector('[data-topbar-list-state="populated"]')).toBeInTheDocument()
  view.rerender(<CanvasBrowser pick onChoose={choose} onAction={action} />)
  expect(shell.querySelector('#page-primary-actions')).toBeEmptyDOMElement()
  expect(shell.querySelector('#page-primary-list-state')).toBeEmptyDOMElement()
  fireEvent.click(content.getByRole('button', {name:'New Canvas'}))
  expect(action).toHaveBeenCalledWith({kind:'new'})
  fireEvent.click(await screen.findByRole('button',{name:'Edit original: Launch'}))
  expect(choose).toHaveBeenCalledWith({canvasId:id,version:4,title:'Launch'})
})

test('switching from cards to the table keeps the current results, version and permissions', async () => {
  const item={id,title:'Launch',head_version:4,width:1080,height:1920,duration_ms:5000,updated_at:'2026-01-01T00:00:00Z',archived_at:null}
  mockApi.listCanvases.mockResolvedValue({items:[item],next_cursor:null,permissions:{create:false,edit:false,delete:false}})
  const choose=jest.fn();render(<CanvasBrowser onChoose={choose} onAction={jest.fn()} />, { wrapper: LibraryShell })
  await screen.findByRole('button',{name:'Open: Launch'})
  fireEvent.click(screen.getByRole('button',{name:'Grid view'}))
  fireEvent.click(screen.getByRole('button',{name:'List view'}))
  const table=screen.getByRole('table');expect(table).toHaveTextContent('Launch')
  fireEvent.click(screen.getByRole('button',{name:'Open: Launch'}))
  expect(choose).toHaveBeenCalledWith({canvasId:id,version:4,title:'Launch'})
  expect(screen.queryByRole('button',{name:'New Canvas'})).not.toBeInTheDocument()
  expect(mockApi.listCanvases).toHaveBeenCalledTimes(1)
})

test('cancelling does not create a Canvas; an ambiguous create reconciles on reopen without reposting', async () => {
  const saved=jest.fn(), cancel=jest.fn()
  const view=()=><Dialog open><DialogContent><CanvasProjectForm action={{kind:'new'}} onSaved={saved} onCancel={cancel}/></DialogContent></Dialog>
  const first=render(view()); fireEvent.click(screen.getByRole('button',{name:'Cancel'}));expect(mockApi.createCanvas).not.toHaveBeenCalled()
  mockApi.createCanvas.mockImplementationOnce((_c,key)=>Promise.reject(new CanvasUnknownOutcomeError(key)))
  fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Spring'}})
  fireEvent.click(screen.getByRole('button',{name:'Create Canvas'})); await screen.findByRole('button',{name:'Check save status'})
  first.unmount(); render(view());mockApi.getCanvasOperation.mockResolvedValueOnce(null)
  fireEvent.click(screen.getByRole('button',{name:'Check save status'})); await screen.findByText(/No receipt is available/)
  expect(screen.queryByRole('button',{name:'Retry same change'})).not.toBeInTheDocument()
  mockApi.getCanvasOperation.mockResolvedValueOnce(receipt)
  fireEvent.click(screen.getByRole('button',{name:'Check save status'})); await waitFor(()=>expect(cancel).toHaveBeenCalledTimes(2))
  expect(mockApi.getCanvasOperation).toHaveBeenCalledWith(mockApi.createCanvas.mock.calls[0][1]);expect(mockApi.createCanvas).toHaveBeenCalledTimes(1);expect(saved).not.toHaveBeenCalled()
})

test('an unconfirmed clone can be retried explicitly with its frozen target, version, title and original key only', async()=>{
  const source='00000000-0000-4000-8000-000000000002', saved=jest.fn()
  mockApi.cloneCanvas.mockImplementationOnce((_id,_version,_title,key)=>Promise.reject(new CanvasUnknownOutcomeError(key))).mockResolvedValueOnce(receipt)
  const item={id:source,head_version:4,title:'Source',width:null,height:null,duration_ms:null,updated_at:'2026-01-01T00:00:00Z',archived_at:null}
  render(<Dialog open><DialogContent><CanvasProjectForm action={{kind:'clone',item}} onSaved={saved} onCancel={jest.fn()}/></DialogContent></Dialog>)
  fireEvent.click(screen.getByRole('button',{name:'Make a copy'}))
  const check=await screen.findByRole('button',{name:'Check save status'})
  mockApi.getCanvasOperation.mockResolvedValueOnce(null);fireEvent.click(check)
  const retry=await screen.findByRole('button',{name:'Retry same change'})
  expect(mockApi.cloneCanvas).toHaveBeenCalledTimes(1);expect(saved).not.toHaveBeenCalled()
  fireEvent.click(retry);await waitFor(()=>expect(saved).toHaveBeenCalledWith(receipt,'Source (copy)'))
  const [first,second]=mockApi.cloneCanvas.mock.calls
  expect(first).toEqual([source,4,'Source (copy)',expect.any(String)]);expect(second).toEqual(first)
  expect(mockApi.getCanvasOperation).toHaveBeenCalledWith(first[3])
})