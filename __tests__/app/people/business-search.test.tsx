import { act, fireEvent, render, screen } from '@testing-library/react'
import PeopleSearchPage from '@/app/people/page'
import { BusinessReference } from '@/app/leads/components/BusinessReference'
import { apiClient } from '@/app/services/api-client-service'
import { createClient } from '@/lib/supabase/client'
import { leadId } from './saved-list-fixtures'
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
const rpc = jest.fn()
const place = { id: 'ChIJ_test', name: 'Coffee Co', website: 'https://www.coffee.example/menu', phone: '123', attributions: [] }
const person = { id: 'role-1', person: { id: 'person-1', full_name: 'Ada Jones' }, organization: { name: place.name } }
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }
async function rowAction(name: string, business = place.name) {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions: ${business}` }), { key: 'Enter' })
  const item = await screen.findByRole('menuitem', { name })
  await act(async () => { fireEvent.click(item) })
}

beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })

beforeEach(() => {
  mockLocale = 'en'
  rpc.mockReset().mockResolvedValue({ data: [], error: null })
  ;(createClient as jest.Mock).mockReturnValue({ rpc })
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
  for (const name of ['Agregar a lista', 'Crear lista', 'Enriquecer selección']) {
    expect(screen.getByRole('button', { name })).toBeDisabled()
  }
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Negocios' }))
  expect(screen.getByRole('button', { name: 'Buscar personas' })).toBeDisabled()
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
  expect(screen.getByText('Businesses: 2 on this page · 2 loaded so far')).toBeInTheDocument()
  expect(screen.getByText('Page 1 · More available')).toBeInTheDocument()
  fireEvent.change(zip, { target: { value: '90210' } })
  await click('Next')
  expect(post.mock.calls.slice(3).map(call => [call[1].postalCode, call[1].pageToken])).toEqual([['01000', 'a'], ['SW1A 1AA', 'c']])
  expect(screen.queryByText(place.name)).not.toBeInTheDocument()
  expect(screen.getByText('Another')).toBeInTheDocument()
  expect(screen.getByText('Businesses: 1 on this page · 3 in total')).toBeInTheDocument()
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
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

const secondPlace = { ...place, id: 'ChIJ_second', name: 'Tea Shop', website: 'https://tea.example' }

async function selectBusinesses(businesses = [place, secondPlace]) {
  post.mockResolvedValueOnce({ success: true, data: { businesses, nextPageToken: 'next' } })
  openBusinesses()
  await click('Search')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all businesses on this page' }))
}

it('shows a skeleton, avatars and a scrollable table, and clears page selection on pagination', async () => {
  const late = deferred<unknown>()
  post.mockReturnValueOnce(late.promise)
  openBusinesses()
  await click('Search')
  expect(screen.getByRole('status', { name: 'Searching…' }).querySelector('.animate-pulse')).not.toBeNull()
  await act(async () => { late.resolve({ success: true, data: { businesses: [place, secondPlace], nextPageToken: 'next' } }) })
  expect(screen.getByRole('region', { name: 'Businesses' })).toHaveClass('overflow-auto')
  expect(screen.getByRole('table').querySelector('thead')).toHaveClass('sticky')
  expect(screen.getByText('CC')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add as leads' })).toBeDisabled()
  expect(screen.queryByText(/use Finder credits to search/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Coffee Co' }))
  expect(screen.getByRole('checkbox', { name: 'Select all businesses on this page' })).toBePartiallyChecked()
  post.mockResolvedValueOnce({ success: true, data: { businesses: [{ ...place, id: 'new' }] } })
  await click('Next')
  expect(screen.getByRole('checkbox', { name: 'Select Coffee Co' })).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Find people' })).toBeDisabled()
})

it('separates the existing business lead from contacts and skips it in bulk saves', async () => {
  rpc.mockResolvedValue({ data: [
    { idx: 0, kind: 'business', status: 'qualified', amount: 1, lead: leadId },
    { idx: 0, kind: 'contact', status: 'lost', amount: 1, lead: '11111111-1111-4111-8111-111111111111' },
    { idx: 0, kind: 'contact', status: 'contacted', amount: 2, lead: null },
  ] })
  await selectBusinesses()
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('finder_lead_summaries', { p_site_id: 'site-a', p_targets: [
    { place: place.id, company: place.name, domain: 'coffee.example' },
    { place: secondPlace.id, company: secondPlace.name, domain: 'tea.example' },
  ] })
  expect(screen.getByRole('link', { name: 'Qualified' })).toHaveAttribute('href', `/leads/${leadId}`)
  expect(screen.getByText('3 contacts')).toBeInTheDocument()
  expect(screen.getByText('1 Lost')).toBeInTheDocument()
  expect(screen.getByText('2 Contacted')).toBeInTheDocument()
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-2' } })
  await click('Add as lead')
  expect(post.mock.calls.slice(1).map(call => call[1].placeId)).toEqual([secondPlace.id])
})

it('refreshes lead status after creation without assuming a new status on idempotent retries', async () => {
  await search()
  rpc.mockResolvedValueOnce({ data: [{ idx: 0, kind: 'business', status: 'converted', amount: 1, lead: leadId }] })
  post.mockResolvedValueOnce({ success: true, data: { leadId } })
  await rowAction('Add as lead')
  expect(screen.getByRole('link', { name: 'Converted' })).toHaveAttribute('href', `/leads/${leadId}`)
  expect(rpc).toHaveBeenCalledTimes(2)
})

it('ignores stale and unavailable summaries without a warning or another paid search', async () => {
  const delayed = deferred<unknown>()
  rpc.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce({ error: { message: 'private failure' } })
  await search()
  post.mockResolvedValueOnce({ success: true, data: { businesses: [secondPlace] } })
  await click('Next')
  await act(async () => delayed.resolve({ data: [{ idx: 0, kind: 'business', status: 'cold', amount: 1, lead: leadId }] }))
  expect(screen.queryByText('Cold')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Lead status unavailable/)).not.toBeInTheDocument()
  expect(post).toHaveBeenCalledTimes(2)
})

it('keeps failed businesses selected and retries only those leads', async () => {
  await selectBusinesses()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: false })
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-1' } })
    .mockResolvedValueOnce({ success: false, error: { message: 'Not saved' } })
    .mockResolvedValueOnce({ success: true, data: { leadId: 'lead-2' } })
  await click('Add as leads')
  expect(screen.getByRole('checkbox', { name: 'Select Coffee Co' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Select Tea Shop' })).toBeChecked()
  expect(screen.getByRole('alert')).toHaveTextContent('Not saved')
  await click('Add as lead')
  expect(post.mock.calls.slice(1).map(call => call[1].placeId)).toEqual([place.id, secondPlace.id, secondPlace.id])
  expect(screen.getAllByRole('link', { name: 'View lead' })).toHaveLength(2)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('stops a bulk save on tab change and ignores stale responses', async () => {
  await selectBusinesses()
  const late = deferred<unknown>()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: false })
  post.mockReturnValueOnce(late.promise)
  await click('Add as leads')
  expect(post).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('checkbox', { name: 'Select Tea Shop' })).toBeDisabled()
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'People' }))
  await act(async () => { late.resolve({ success: true, data: { leadId: 'late' } }) })
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Businesses' }))
  expect(post).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('link', { name: 'View lead' })).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Select Tea Shop' })).not.toBeChecked()
})

it('skips ambiguous companies and keeps business selection separate from people', async () => {
  await selectBusinesses([place, { ...secondPlace, website: '' }])
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [] } })
  post.mockResolvedValueOnce({ success: true, data: { search_results: [person] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 1 } })
  await click('Find people')
  expect(screen.getByText(/Could not identify these employers: Tea Shop/)).toBeInTheDocument()
  expect(post.mock.calls[1][1].organization_domains).toEqual(['coffee.example'])
  expect(post).toHaveBeenCalledTimes(3)
  expect(screen.getByRole('button', { name: 'Add to list' })).toBeDisabled()
  fireEvent.click(screen.getByText('Ada Jones'))
  expect(screen.getByRole('button', { name: 'Enrich selected' })).toBeEnabled()
  await click('Back')
  expect(screen.getByRole('checkbox', { name: 'Select all businesses on this page' })).toBeChecked()
  await click('Clear selection')
  expect(screen.queryByRole('button', { name: 'Add to list' })).not.toBeInTheDocument()
})

it('groups employee searches by unique domains and only saves explicitly selected people', async () => {
  await selectBusinesses([place, secondPlace, { ...place, id: 'branch' }])
  post.mockResolvedValueOnce({ success: true, data: { search_results: [person, { ...person, person: { id: 'p2', full_name: 'Lee' } }] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 2 } })
    .mockResolvedValueOnce({ success: true, data: { list: { id: 'l' }, added_count: 2 } })
  expect(screen.queryByRole('button', { name: 'Add to list' })).not.toBeInTheDocument()
  await click('Find people')
  expect(post.mock.calls[1][1]).toMatchObject({ organization_domains: ['coffee.example', 'tea.example'], role_is_current: true })
  expect(post).toHaveBeenCalledTimes(3)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all people on this page' }))
  expect(screen.getByRole('button', { name: 'Add to list' })).toBeEnabled()
  await click('Create list')
  fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Team' } })
  await click('Create list')
  expect(post.mock.calls[3][1].person_ids).toEqual(['person-1', 'p2'])
})

it('paginates only active employer filters in a mixed people search', async () => {
  await selectBusinesses([place, { ...secondPlace, website: '' }])
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [{ id: 71, text: secondPlace.name }] } })
  post.mockResolvedValueOnce({ success: true, data: { search_results: [person] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 1 } })
    .mockResolvedValueOnce({ success: true, data: { search_results: [] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 9, total_search_results: 12 } })
    .mockResolvedValueOnce({ success: true, data: { search_results: [] } })
  await click('Find people')
  expect(screen.getByRole('button', { name: 'Enrich selected' })).toBeDisabled()
  await click('2')
  expect(post).toHaveBeenCalledTimes(6)
  expect(post.mock.calls[5][1]).toEqual({ site_id: 'site-a', organizations: [71], page: 1, role_is_current: true })
  expect(apiClient.get).toHaveBeenCalledTimes(1)
})

it('sends only the place ID for server-side import when the directory is unavailable', async () => {
  await search()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: false })
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-1' } })
  await rowAction('Add as lead')
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1][1]).toEqual({ action: 'lead', site_id: 'site-a', placeId: place.id })
  expect(screen.getByRole('link', { name: 'View lead' })).toHaveAttribute('href', '/leads/lead-1')
})

it('uses a unique independent organization label without requiring employee search', async () => {
  await search()
  ;(apiClient.get as jest.Mock).mockResolvedValue({ success: true, data: { results: [
    { id: 71, text: 'Coffee Company - coffee.example' }, { id: 92, text: 'Coffee Co - unrelated.example' },
  ] } })
  post.mockResolvedValueOnce({ success: true, data: { leadId: 'lead-1' } })
  await rowAction('Add as lead')
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[1][1]).toEqual({ action: 'lead', site_id: 'site-a', placeId: place.id,
    organizationName: 'Coffee Company', organizationId: 71, organizationDomain: 'coffee.example' })
})

it('keeps the correct independent company per bulk row, even when a domain lookup misses', async () => {
  await selectBusinesses()
  ;(apiClient.get as jest.Mock).mockResolvedValueOnce({ success: true, data: { results: [] } })
    .mockResolvedValueOnce({ success: true, data: { results: [{ id: 71, text: 'Coffee Co' }] } })
    .mockResolvedValueOnce({ success: true, data: { results: [{ id: 89, text: 'Tea Shop - tea.example' }] } })
  post.mockResolvedValue({ success: true, data: { leadId } })
  await click('Add as leads')
  expect(post.mock.calls.slice(1).map(call => call[1])).toEqual([
    { action: 'lead', site_id: 'site-a', placeId: place.id, organizationName: 'Coffee Co', organizationId: 71 },
    { action: 'lead', site_id: 'site-a', placeId: secondPlace.id, organizationName: 'Tea Shop',
      organizationId: 89, organizationDomain: 'tea.example' },
  ])
})

it('reviews current employees before submitting only provider person IDs', async () => {
  await search()
  post.mockResolvedValueOnce({ success: true, data: { search_results: [person, { id: 'no-person' },
    { ...person, is_current: false, person: { id: 'past', full_name: 'Former employee' } }] } })
    .mockResolvedValueOnce({ success: true, data: { total_persons: 1 } })
    .mockResolvedValueOnce({ success: true, data: { list: { id: 'l' }, added_count: 1 } })
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions: ${place.name}` }), { key: 'Enter' })
  const find = await screen.findByRole('menuitem', { name: 'Find people' })
  expect(screen.queryByRole('menuitem', { name: 'Add to list' })).not.toBeInTheDocument()
  await act(async () => { fireEvent.click(find) })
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
  await rowAction('Find people')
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
  await rowAction('Find people')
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
  await rowAction('Find people')
  await click('Back')
  await act(async () => { late.resolve({ success: true, data: { results: [{ id: 71, text: place.name }] } }) })
  expect(post).toHaveBeenCalledTimes(1)
  expect(screen.getByText(place.name)).toBeInTheDocument()
})

it('distinguishes failed employee searches from empty results', async () => {
  await search()
  post.mockResolvedValue({ success: false, error: { message: 'Search unavailable' } })
  await rowAction('Find people')
  expect(screen.getByRole('alert')).toHaveTextContent('Search unavailable')
  expect(screen.queryByText(/No current employees/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add to list' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Add as lead' })).toBeEnabled()
})

it('keeps saved company data visible when details are unavailable or belong to a different branch', async () => {
  post.mockResolvedValueOnce({ success: true, data: secondPlace })
  render(<BusinessReference siteId="site-a" leadId="lead-a" company={{ google_place_id: place.id,
    name: 'Coffee Company', website: 'https://coffee.example' }} />)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByText('Coffee Company')).toBeInTheDocument()
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://coffee.example/')
  expect(screen.queryByText(secondPlace.name)).not.toBeInTheDocument()
})

it('allows retrying a failed business lookup in the company tab', async () => {
  post.mockRejectedValueOnce(new Error('Unavailable'))
  post.mockResolvedValueOnce({ success: true, data: place })
  render(<BusinessReference siteId="site-a" leadId="lead-a" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load results')
  await click('Retry')
  expect(post.mock.calls[1][1]).toEqual({ action: 'details', site_id: 'site-a', leadId: 'lead-a' })
  expect(screen.getByText(place.phone)).toHaveAttribute('href', 'tel:123')
})