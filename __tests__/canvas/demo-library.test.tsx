import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRouter } from 'next/navigation'
import { randomUUID } from 'node:crypto'
import CanvasPage from '@/app/canvas/page'
import { LibraryShell } from './library-shell'
import { ScreenAccessProvider, useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'

let mockSite: string | undefined
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: mockSite ? { id: mockSite } : null }) }))
jest.mock('@/app/context/WorkspaceAccessSnapshot', () => ({ useWorkspaceAccessSnapshot: () => ({ siteId: null, retry: () => {} }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => { throw Error('No backend client expected') } }))
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => { throw Error('No Canvas transport expected') } }))

const opener = (title: string) => screen.queryByRole('button', { name: `Open: ${title}` })
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 })
const push = jest.fn()
beforeAll(() => { if (!crypto.randomUUID) Object.defineProperty(crypto,'randomUUID',{configurable:true,value:randomUUID}) })
beforeEach(() => {
  mockSite = 'demo-saas-en-123'; sessionStorage.clear(); push.mockReset(); jest.mocked(fetch).mockClear()
  jest.mocked(useRouter).mockReturnValue({ bfcacheId:'canvas-demo',push,replace:jest.fn(),back:jest.fn(),forward:jest.fn(),refresh:jest.fn(),prefetch:jest.fn() })
})
afterEach(() => { expect(fetch).not.toHaveBeenCalled() })

test.each([
  ['demo-saas-en-123', 'Product launch film'], ['demo-ecom-es-456', 'Spring lookbook'], ['demo-habituall', 'Open studio week'],
])('opens a full-page editor URL for the selected %s sample without a modal', (site, title) => {
  mockSite = site
  render(<CanvasPage />, { wrapper: LibraryShell })
  expect(screen.queryByText(/demo|preview mode/i)).not.toBeInTheDocument()
  fireEvent.click(opener(title)!)
  expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/canvas\/[a-f0-9-]{36}$/))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('searches, creates and keeps local projects isolated by workspace across navigation', async () => {
  const view = render(<CanvasPage />, { wrapper: LibraryShell })
  fireEvent.click(screen.getByRole('button', { name: 'Grid view' }))
  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(within(screen.getByRole('table')).getByText('Product launch film')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Search canvases' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Search canvases' }))
  const search = screen.getByRole('textbox', { name: 'Search canvases' })
  fireEvent.change(search, { target: { value: 'NOT FOUND' } })
  expect(screen.getByText('No matching canvases')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reset search' }))
  tab('Archived'); expect(opener('Winter keynote')).toBeInTheDocument()
  expect(opener('Product launch film')).toBeNull()
  fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'New Canvas' }))
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft motion study' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Canvas' }))
  await screen.findByRole('button', { name:'Open: Draft motion study' })
  expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/canvas\/[a-f0-9-]{36}$/))
  mockSite = 'demo-habituall'; view.rerender(<CanvasPage />)
  expect(opener('Open studio week')).toBeInTheDocument()
  expect(opener('Draft motion study')).toBeNull()
  mockSite = 'demo-saas-en-123'; view.rerender(<CanvasPage />)
  expect(opener('Draft motion study')).toBeInTheDocument()
})

test('local actions rename, copy, archive and restore without invoking the live forms', async () => {
  render(<CanvasPage />, { wrapper: LibraryShell })
  async function action(title: string, menu: string, confirm: string, newTitle?: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${title}` }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: menu }))
    const dialog = within(await screen.findByRole('dialog'))
    if (newTitle) fireEvent.change(dialog.getByLabelText('Title'), { target: { value: newTitle } })
    fireEvent.click(dialog.getByRole('button', { name: confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  }
  await action('Product launch film', 'Rename', 'Rename Canvas', 'Launch cut')
  await action('Launch cut', 'Make a copy', 'Make a copy')
  await action('Launch cut (copy)', 'Archive', 'Archive Canvas')
  expect(opener('Launch cut (copy)')).toBeNull()
  tab('Archived'); await action('Launch cut (copy)', 'Unarchive', 'Unarchive Canvas')
  tab('Active'); expect(opener('Launch cut (copy)')).toBeInTheDocument()
})

function NavProof() {
  const access = useScreenAccess()
  const flags = useCanvasFeatures()
  return <output>{JSON.stringify([access.canDiscoverCanvas, access.canAccessNavKey('canvases'), flags.editor, flags.assistant, flags.media])}</output>
}

test('only a selected registered demo is discoverable without live access; URL/cookie hints do not bypass the gate', () => {
  const view = render(<ScreenAccessProvider><NavProof /><CanvasPage /></ScreenAccessProvider>, { wrapper: LibraryShell })
  expect(screen.getByText('[true,true,false,false,false]')).toBeInTheDocument()
  document.cookie = 'market_fit_demo_site_id=demo-saas-en-123; path=/'
  window.history.replaceState(null, '', '/canvas?client=demo-saas-en-123')
  try {
    for (const site of [undefined, 'demo-unknown', '550e8400-e29b-41d4-a716-446655440000']) {
      mockSite = site; view.rerender(<ScreenAccessProvider><NavProof /><CanvasPage /></ScreenAccessProvider>)
      expect(screen.getByText('[false,false,false,false,false]')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Canvas unavailable' })).toBeInTheDocument()
      expect(opener('Product launch film')).toBeNull()
    }
  } finally {
    document.cookie = 'market_fit_demo_site_id=; max-age=0; path=/'
    window.history.replaceState(null, '', '/')
  }
})