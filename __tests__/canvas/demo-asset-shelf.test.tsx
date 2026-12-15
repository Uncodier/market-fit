import '@testing-library/jest-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { DemoAssetLibrary } from '@/app/canvas/demo/DemoAssetLibrary'
import { readDemoAssetPreviews } from '@/app/canvas/demo/workspace-assets'
import { importDemoAsset } from '@/app/canvas/demo/recorded-media'

jest.mock('@/app/canvas/demo/recorded-media', () => {
  const actual = jest.requireActual<typeof import('@/app/canvas/demo/recorded-media')>('@/app/canvas/demo/recorded-media')
  return { ...actual, importDemoAsset: jest.fn(actual.importDemoAsset) }
})

const saas = 'demo-saas-en-123', cowork = 'demo-habituall', ecom = 'demo-ecom-es-456'
const screenshot = 'Product Screenshot - Dashboard', guidelines = 'Acme SaaS Brand Guidelines'
const video = 'Video Promo Verano', logo = 'Logo Oficial Moda Rápida'
const insert = jest.fn(), startDrag = jest.fn(), onAsset = jest.fn()
const shelf = (siteId: string, canEdit = true) => <DemoAssetLibrary {...{ siteId, canEdit, insert, startDrag, onAsset }} />
const button = (name: string) => screen.getByRole('button', { name })
const insertButton = () => screen.queryByRole('button', { name: 'Insert at playhead' })

beforeEach(() => jest.clearAllMocks())
afterEach(() => expect(fetch).not.toHaveBeenCalled())

test.each([
  { site: saas, prefix: 'asset-saas', newest: screenshot, older: guidelines, mime: 'image/png', olderMime: 'application/pdf' },
  { site: cowork, prefix: 'asset-habituall', newest: screenshot, older: guidelines, mime: 'image/png', olderMime: 'application/pdf' },
  { site: ecom, prefix: 'asset-ecom', newest: video, older: logo, mime: 'video/mp4', olderMime: 'image/png' },
])('shows only the finalized $site asset rows, without links, external previews or inserts', async fixture => {
  const { site, prefix, newest, older, mime, olderMime } = fixture
  await expect(readDemoAssetPreviews(site)).resolves.toEqual([
    { id: `${prefix}-2`, name: newest, mime },
    { id: `${prefix}-1`, name: older, mime: olderMime },
  ])
  const { container } = render(shelf(site))
  expect(screen.getByRole('status', { name: 'Loading assets' })).toBeVisible()
  await screen.findByRole('button', { name: newest })
  expect(screen.queryByRole('status', { name: 'Loading assets' })).toBeNull()
  const group = within(screen.getByRole('group', { name: 'Workspace assets' }))
  expect(group.getByRole('button', { name: 'Add asset' })).toBeEnabled()
  const items = group.getAllByRole('button', { pressed: false })
  expect(items).toHaveLength(2)
  expect(items[0]).toHaveAccessibleName(newest)
  expect(items[1]).toHaveAccessibleName(older)
  fireEvent.click(button('Orbit badge'))
  expect(insertButton()).toBeVisible()
  for (const item of items) {
    expect(item).toHaveTextContent('Preview only')
    expect(item).toHaveAttribute('draggable', 'false')
    fireEvent.click(item); fireEvent.doubleClick(item); fireEvent.dragStart(item)
    expect(item).toHaveAttribute('aria-pressed', 'true')
    expect(insertButton()).toBeNull()
  }
  expect(container.querySelector('[src], [srcset], [href], [poster], object, iframe')).toBeNull()
  expect(insert).not.toHaveBeenCalled()
  expect(startDrag).not.toHaveBeenCalled()
})

test('even without search matches a demo file is imported and validated locally only on Confirm', async () => {
  const view = render(shelf(saas))
  await screen.findByRole('button', { name: screenshot })
  fireEvent.change(screen.getByLabelText('Find assets'), { target: { value: 'no match' } })
  const group = within(screen.getByRole('group', { name: 'Workspace assets' }))
  fireEvent.click(group.getByRole('button', { name: 'Add asset' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add asset' }))
  const picker = dialog.getByLabelText('Choose a file to upload'), confirm = dialog.getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeDisabled()
  const empty = new File([], 'empty.png', { type: 'image/png' })
  fireEvent.change(picker, { target: { files: [empty] } })
  expect(dialog.getByText(empty.name)).toBeVisible()
  expect(confirm).toBeEnabled()
  expect(importDemoAsset).not.toHaveBeenCalled()
  fireEvent.click(confirm)
  expect(importDemoAsset).toHaveBeenCalledTimes(1)
  expect(importDemoAsset).toHaveBeenCalledWith(saas, empty)
  expect(await group.findByRole('alert')).toHaveTextContent('Choose a non-empty file')
  view.rerender(shelf(saas, false))
  expect(screen.queryByRole('button', { name: 'Add asset' })).toBeNull()
  expect(screen.queryByLabelText('Choose a file to upload')).toBeNull()
})

test('switching workspaces clears the previous results and selection; unknown sites have no demo shelf', async () => {
  const view = render(shelf(ecom))
  fireEvent.click(await screen.findByRole('button', { name: logo }))
  fireEvent.change(screen.getByLabelText('Find assets'), { target: { value: ' spark ' } })
  expect(screen.queryByRole('button', { name: logo })).toBeNull()
  fireEvent.click(button('Studio spark'))
  expect(insertButton()).toBeVisible()
  view.rerender(shelf(saas))
  expect(screen.getByLabelText('Find assets')).toHaveValue('')
  expect(insertButton()).toBeNull()
  expect(await screen.findByRole('button', { name: guidelines })).toBeVisible()
  expect(screen.queryByRole('button', { name: logo })).toBeNull()
  for (const id of ['demo-unknown', '10000000-0000-4000-8000-000000000001']) {
    view.rerender(shelf(id))
    expect(screen.queryByRole('region', { name: 'Asset library' })).toBeNull()
    await expect(readDemoAssetPreviews(id)).resolves.toEqual([])
  }
})

test('only the three bundled SVGs can insert or start a layer drag, and only in an editable revision', async () => {
  const view = render(shelf(ecom))
  await screen.findByRole('button', { name: video })
  const art = within(screen.getByRole('group', { name: 'Bundled artwork' }))
  expect(art.getAllByRole('button')).toHaveLength(3)
  for (const name of ['Orbit badge', 'Mountain peaks', 'Studio spark']) {
    const tile = art.getByRole('button', { name })
    const path = tile.querySelector('svg path')!
    expect(tile).toHaveAttribute('draggable', 'true')
    fireEvent.click(tile); fireEvent.click(button('Insert at playhead'))
    const layer = insert.mock.lastCall![0]
    expect(layer).toEqual({ kind: 'svg', name, html: expect.stringContaining(`d="${path.getAttribute('d')}"`) })
    expect(layer.html).not.toMatch(/https?:|(?:href|src|data-asset-id)=/i)
    fireEvent.doubleClick(tile); expect(insert).toHaveBeenLastCalledWith(layer)
    fireEvent.dragStart(tile); expect(startDrag).toHaveBeenLastCalledWith(expect.anything(), { type: 'layer', layer })
  }
  expect(insert).toHaveBeenCalledTimes(6)
  expect(startDrag).toHaveBeenCalledTimes(3)
  view.rerender(shelf(ecom, false))
  insert.mockClear(); startDrag.mockClear()
  const tile = button('Studio spark')
  expect(tile).toHaveAttribute('draggable', 'false')
  fireEvent.click(tile); fireEvent.doubleClick(tile); fireEvent.dragStart(tile)
  expect(insertButton()).toBeNull()
  expect(insert).not.toHaveBeenCalled()
  expect(startDrag).not.toHaveBeenCalled()
})