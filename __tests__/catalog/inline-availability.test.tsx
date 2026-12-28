import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useSearchParams } from 'next/navigation'
import { SWRConfig } from 'swr'
import { listCatalogItems, updateCatalogAvailability } from '@/app/catalog/actions'
import { listCatalogPageCategories } from '@/app/catalog/list-categories'
import CatalogPage from '@/app/catalog/page'
import { marketplaceItem } from '../marketplace/catalog-fixture'
import type { ReactNode } from 'react'

jest.mock('@/app/catalog/actions', () => ({ listCatalogItems: jest.fn(), updateCatalogAvailability: jest.fn() }))
jest.mock('@/app/catalog/list-categories', () => ({ listCatalogPageCategories: jest.fn() }))
jest.mock('@/app/catalog/reorder-actions', () => ({ reorderCatalogDisplay: jest.fn() }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: () => '' }) }))
jest.mock('@/app/hooks/use-kanban-edit-access', () => ({ useKanbanEditAccess: () => true }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useMobileView: () => ['table', jest.fn()], useIsMobile: () => false }))
jest.mock('@/app/catalog/components/CreateCatalogItemDialog', () => ({ CreateCatalogItemDialog: () => null }))
jest.mock('@/app/catalog/components/EditCatalogCategoryDialog', () => ({ EditCatalogCategoryDialog: () => null }))
jest.mock('@/app/catalog/components/KanbanView', () => ({ KanbanView: () => null }))
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: { children: ReactNode }) => <div>{children}</div> }))

const item = (id: string) => ({ ...marketplaceItem(id), site_id: 'site', availability_mode: 'manual' as const })
const first = item('First'), second = item('Second'), variant = { ...item('Variant'), parent_id: second.id }
const searchId = '11111111-1111-4111-8111-111111111111'
const originalScroll = HTMLElement.prototype.scrollIntoView

beforeEach(() => {
  jest.clearAllMocks()
  HTMLElement.prototype.scrollIntoView = jest.fn()
  window.history.replaceState(null, '', '/catalog?q=shoes')
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams('q=shoes') as ReturnType<typeof useSearchParams>)
  jest.mocked(listCatalogItems).mockResolvedValue({ data: [first, second, variant], count: 3, search_id: searchId })
  jest.mocked(listCatalogPageCategories).mockResolvedValue({ data: [], complete: false })
})

afterEach(() => { HTMLElement.prototype.scrollIntoView = originalScroll })

function selector(name: string) {
  return within(screen.getByText(name).closest('tr')!).getByRole('combobox')
}

async function choose(control: HTMLElement, status: string) {
  fireEvent.keyDown(control, { key: 'Enter' })
  const option = await screen.findByRole('option', { name: status })
  await act(async () => { fireEvent.keyDown(option, { key: 'Enter' }) })
}

it.each([true, false])('keeps other rows editable and merges out-of-order saves without refetching (first succeeds: %s)', async succeeds => {
  let finish!: (result: Awaited<ReturnType<typeof updateCatalogAvailability>>) => void
  jest.mocked(updateCatalogAvailability)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ data: { ...second, availability_status: 'unavailable' },
      variants: [{ ...variant, availability_status: 'unavailable' }] })

  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><CatalogPage /></SWRConfig>)
  await screen.findByText(first.name)
  const control = selector(first.name)
  await choose(control, 'Sold Out')
  expect(control).toHaveTextContent('Sold Out')
  expect(control).toBeDisabled()
  expect(selector(second.name)).toBeEnabled()
  await choose(selector(second.name), 'Unavailable')
  await act(async () => finish(succeeds ? { data: { ...first, availability_status: 'sold_out' }, variants: [] } : { error: 'Failed' }))

  expect(selector(first.name)).toBe(control)
  expect(control).toBeEnabled()
  expect(control).toHaveTextContent(succeeds ? 'Sold Out' : 'Available')
  expect(selector(second.name)).toHaveTextContent('Unavailable')
  expect(selector(variant.name)).toHaveTextContent('Unavailable')
  expect(updateCatalogAvailability).toHaveBeenCalledTimes(2)
  expect(listCatalogItems).toHaveBeenCalledTimes(1)
  expect(listCatalogPageCategories).toHaveBeenCalledTimes(1)
  expect(new URLSearchParams(window.location.search).get('search_id')).toBe(searchId)
})