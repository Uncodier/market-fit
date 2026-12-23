import { act, fireEvent, render, screen } from '@testing-library/react'
import PeopleSearchPage from '@/app/people/page'
import { BusinessReference } from '@/app/leads/components/BusinessReference'
import { apiClient } from '@/app/services/api-client-service'
import { deferred } from './test-helpers'

jest.mock('@/app/services/api-client-service', () => ({ apiClient: { post: jest.fn(), get: jest.fn() } }))
jest.mock('@/app/context/LayoutContext', () => ({ useLayout: () => ({ sidebarWidth: 240 }) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site-a' } }) }))
let mockLocale = 'en'
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ locale: mockLocale, t: () => '' }) }))
jest.mock('@/app/context/BillingLimitContext', () => ({ useBillingLimit: () => ({}) }))
jest.mock('@/app/hooks/use-billing-check', () => ({ useBillingCheck: () => ({ creditsAvailable: 100 }) }))
jest.mock('@/app/hooks/use-mobile-view', () => ({ useIsMobile: () => false }))
jest.mock('@/app/segments/actions', () => ({ getSegments: jest.fn() }))
jest.mock('@/app/commerce/resolve-relation', () => ({ resolveRelationId: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }))

const post = apiClient.post as jest.Mock
const place = { id: 'ChIJ_test', name: 'Coffee Co', website: 'https://www.coffee.example/menu', phone: '123', attributions: [] }
const person = { id: 'role-1', person: { id: 'person-1', full_name: 'Ada Jones' }, organization: { name: place.name } }
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }

beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })

beforeEach(() => {
  mockLocale = 'en'
  post.mockReset()
  ;(apiClient.get as jest.Mock).mockReset()
})

function openBusinesses() {
  render(<PeopleSearchPage />)
  expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['People', 'Businesses', 'Lists'])
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Businesses' }))
  fireEvent.change(screen.getByLabelText('Business name or category'), { target: { value: 'Coffee' } })
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'London' } })
}

async function search(website = place.website) {
  post.mockResolvedValueOnce({ success: true, data: { businesses: [{ ...place, website }], nextPageToken: 'next' } })
  openBusinesses()
  await click('Search')
  expect(screen.getByText(place.name)).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(1)
}

it('uses one-word Spanish tabs and keeps specialized cards collapsed', () => {
  mockLocale = 'es'
  render(<PeopleSearchPage />)
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Personas', 'Negocios', 'Listas'])
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Negocios' }))
  expect(document.title).toBe('Buscar negocios | Market Fit')
  expect(screen.queryByText('Buscar negocios')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Códigos postales')).toBeInTheDocument()
  expect(screen.queryByLabelText('Potencia mínima (kW)')).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Carga eléctrica'))
  expect(screen.getByLabelText('Potencia mínima (kW)')).toBeInTheDocument()
})

it('merges pasted and draft postal codes, checks exact matches and paginates only active areas', async () => {
  openBusinesses()
  const zip = screen.getByLabelText('Postal codes')
  fireEvent.paste(zip, { clipboardData: { getData: () => '01000, 01000\n01020' } })
  expect(screen.getByRole('button', { name: 'Remove 01000' })).toBeInTheDocument()
  fireEvent.change(zip, { target: { value: 'sw1a 1aa' } })
  expect(screen.getByText(/Up to 3 Google requests/)).toHaveTextContent('0.3 credits')
  const first = { ...place, postalCode: '01000' }
  const second = { ...place, postalCode: 'SW1A1AA', id: '2', name: 'Second' }
  const batch = (businesses: unknown[], nextPageToken?: string) => ({ success: true, data: { businesses, nextPageToken } })
  post.mockResolvedValueOnce(batch([first, first, { ...second, name: 'Wrong area' }], 'a'))
    .mockResolvedValueOnce(batch([{ ...place, id: '3', name: 'Unknown area' }]))
    .mockResolvedValueOnce(batch([second], 'c'))
    .mockResolvedValueOnce(batch([first]))
    .mockResolvedValueOnce(batch([{ ...second, id: '4', name: 'Another' }]))
  await click('Search')
  expect(post.mock.calls.map(call => call[1].postalCode)).toEqual(['01000', '01020', 'SW1A 1AA'])
  expect(screen.getAllByText(place.name)).toHaveLength(1)
  expect(screen.getByText('Second')).toBeInTheDocument()
  expect(screen.queryByText(/Wrong area|Unknown area/)).not.toBeInTheDocument()
  fireEvent.change(zip, { target: { value: '90210' } })
  await click('Next')
  expect(post.mock.calls.slice(3).map(call => [call[1].postalCode, call[1].pageToken])).toEqual([['01000', 'a'], ['SW1A 1AA', 'c']])
  expect(screen.queryByText(place.name)).not.toBeInTheDocument()
  expect(screen.getByText('Another')).toBeInTheDocument()
  post.mockResolvedValueOnce(batch([first], 'a')).mockResolvedValueOnce(batch([])).mockResolvedValueOnce(batch([second], 'c'))
  await click('Previous')
  expect(screen.getByText(place.name)).toBeInTheDocument()
  expect(screen.getByText('Second')).toBeInTheDocument()
})

it('blocks excessive ZIP fan-out and allows clearing a card without losing the query', async () => {
  openBusinesses()
  fireEvent.change(screen.getByLabelText('Postal codes'), { target: { value: '01000 01001 01002 01003 01004 01005' } })
  expect(screen.getByRole('alert')).toHaveTextContent(/five valid postal codes/)
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
  await click('Clear Area & postal codes')
  expect(screen.getByLabelText('Postal codes')).toHaveValue('')
  expect(screen.getByLabelText('Business name or category')).toHaveValue('Coffee')
  expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled()
  expect(post).not.toHaveBeenCalled()
})

it('retains collapsed rating and availability filters and resets them with Clear', async () => {
  openBusinesses()
  fireEvent.click(screen.getByText('Availability'))
  fireEvent.click(screen.getByRole('switch', { name: 'Open now' }))
  fireEvent.click(screen.getByText('Availability'))
  fireEvent.click(screen.getByText('Rating & price'))
  await click('$$')
  await click('$$$')
  post.mockResolvedValue({ success: true, data: { businesses: [] } })
  await click('Search')
  expect(post.mock.calls[0][1]).toMatchObject({ openNow: true, priceLevels: ['PRICE_LEVEL_MODERATE', 'PRICE_LEVEL_EXPENSIVE'] })
  await click('Clear')
  expect(screen.getByRole('button', { name: '$$' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()
})

it('creates a lead directly without worker, employee search or Google display data', async () => {
  await search()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: false })
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-1' } })
  await click('Add as lead')
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1][1]).toEqual({ action: 'lead', site_id: 'site-a', placeId: place.id, label: 'Coffee · London' })
  expect(screen.getByRole('link', { name: 'View lead' })).toHaveAttribute('href', '/leads/lead-1')
})

it('uses a unique independent organization label without requiring employee search', async () => {
  await search()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [
    { id: 71, text: 'Coffee Company - coffee.example' }, { id: 92, text: 'Coffee Co - unrelated.example' },
  ] } })
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-1' } })
  await click('Add as lead')
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1][1]).toEqual({ action: 'lead', site_id: 'site-a', placeId: place.id, organizationName: 'Coffee Company' })
})

it('reviews current employees before submitting only provider person IDs', async () => {
  await search()
  post.mockResolvedValueOnce({ success: true, data: { search_results: [person, { id: 'no-person' },
    { ...person, is_current: false, person: { id: 'past', full_name: 'Former employee' } }] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 1 } })
    .mockResolvedValueOnce({ success: true, data: { list: { id: 'l' }, added_count: 1 } })
  await click('Add to list')
  expect(post.mock.calls[1][1]).toEqual({ site_id: 'site-a', organization_domains: ['coffee.example'], role_is_current: true, page: 0 })
  expect(screen.queryByText('Former employee')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add to list' })).toBeDisabled()
  fireEvent.click(screen.getByText('Ada Jones').closest('tr')!)
  await click('Create list')
  fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Staff' } })
  await click('Create list')
  expect(post.mock.calls[3][1]).toEqual({ site_id: 'site-a', name: 'Staff', person_ids: ['person-1'], request_id: expect.any(String) })
  await click('Back')
  expect(screen.getByText(place.name)).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(4)
})

it('resolves an exact company without a website and offers a lead instead of saving an empty list', async () => {
  await search('')
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [{ text: `${place.name} - coffee.example`, id: 71 }] } })
  post.mockResolvedValueOnce({ success: true, data: { search_results: [] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 0 } })
  await click('Add to list')
  expect(post.mock.calls[1][1].organizations).toEqual([71])
  expect(screen.getByText(/No current employees/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add as lead' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Create list' })).toBeDisabled()
  expect(post).toHaveBeenCalledTimes(3)
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-2' } })
  await click('Add as lead')
  expect(screen.getByRole('link', { name: 'View lead' })).toHaveAttribute('href', '/leads/lead-2')
  expect(post.mock.calls[3][1]).toMatchObject({ action: 'lead', placeId: place.id })
})

it('does not search a social network or run an unfiltered search when the company is ambiguous', async () => {
  await search('https://instagram.com/coffee')
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [1, 2].map(id => ({ id, text: place.name })) } })
  await click('Add to list')
  expect(screen.getByText(/unique employer/)).toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(1)
})

it('uses the submitted filters for pagination and ignores stale tab results', async () => {
  await search()
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Paris' } })
  const late = deferred<unknown>()
  post.mockReturnValueOnce(late.promise)
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(post.mock.calls[1][1]).toMatchObject({ location: 'London', pageToken: 'next' })
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'People' }))
  await act(async () => { late.resolve({ success: true, data: { businesses: [] } }) })
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Businesses' }))
  expect(screen.getByText(place.name)).toBeInTheDocument()
})

it('does not send a paid employee query if review is closed while resolving the employer', async () => {
  await search('')
  const late = deferred<unknown>()
  ;(apiClient.get as jest.Mock).mockReturnValueOnce(late.promise)
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }))
  await click('Back')
  await act(async () => { late.resolve({ success: true, data: { results: [{ id: 71, text: place.name }] } }) })
  expect(post).toHaveBeenCalledTimes(1)
  expect(screen.getByText(place.name)).toBeInTheDocument()
})

it('distinguishes failed employee searches from empty results', async () => {
  await search()
  post.mockResolvedValue({ success: false, error: { message: 'Search unavailable' } })
  await click('Add to list')
  expect(screen.getByRole('alert')).toHaveTextContent('Search unavailable')
  expect(screen.queryByText(/No current employees/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add to list' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Add as lead' })).toBeEnabled()
})

it('requests live business details only on demand from the lead', async () => {
  post.mockResolvedValueOnce({ success: true, data: place })
  render(<BusinessReference siteId="site-a" leadId="lead-a" />)
  expect(post).not.toHaveBeenCalled()
  await click('Show business details')
  expect(post.mock.calls[0][1]).toEqual({ action: 'details', site_id: 'site-a', leadId: 'lead-a' })
  expect(screen.getByText(place.phone)).toHaveAttribute('href', 'tel:123')
})