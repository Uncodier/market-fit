import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { CreditUsageHistory } from '@/app/components/billing/credit-usage-history'
import type { CreditTransaction } from '@/app/components/billing/credit-history-layout'
import { useSite } from '@/app/context/SiteContext'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: () => '' }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('recharts', () => ({ ResponsiveContainer: () => <div data-testid="credit-chart" /> }))

type PageResult = { data: CreditTransaction[] | null; count: number | null; error?: Error }
type Request = { siteId: string; from: number; to: number; resolve: (result: PageResult) => void }
let requests: Request[]
const row = (index: number, siteId = 'site-a'): CreditTransaction => ({
  id: `${siteId}-${index}`, site_id: siteId, amount: -3, transaction_type: 'usage',
  description: `${siteId} transaction ${index}`, created_at: '2026-12-23T12:00:00Z',
})

function selectSite(id: string) {
  jest.mocked(useSite).mockReturnValue({ currentSite: { id } } as never)
}

function expectSkeleton(size: number) {
  const table = screen.getByRole('table')
  expect(table.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  expect(within(table).getAllByRole('columnheader').map(header => header.textContent)).toEqual(['Date', 'Type', 'Description', 'Amount'])
  expect(table.querySelectorAll('tbody[aria-hidden="true"] > tr')).toHaveLength(size)
  expect(screen.getByRole('status')).toHaveTextContent('Loading credit history...')
}

async function settle(request: number, result: PageResult) {
  await act(async () => { requests[request].resolve(result) })
}

beforeEach(() => {
  requests = []
  selectSite('site-a')
  jest.mocked(createClient).mockReturnValue({
    from: jest.fn(() => ({
      select: (_columns: string, options?: { count: string }) => ({
        eq: (_field: string, siteId: string) => ({
          order: () => options?.count === 'exact' ? {
            range: (from: number, to: number) => new Promise<PageResult>(resolve => requests.push({ siteId, from, to, resolve })),
          } : Promise.resolve({ data: [row(1, siteId)], error: null }),
        }),
      }),
    })),
  } as never)
})

it('replaces only the current rows while paging and sizes the skeleton to the last page', async () => {
  render(<CreditUsageHistory />)
  expectSkeleton(10)
  expect(requests[0]).toMatchObject({ siteId: 'site-a', from: 0, to: 9 })
  await settle(0, { data: Array.from({ length: 10 }, (_, index) => row(index + 1)), count: 12 })
  const chart = screen.getByTestId('credit-chart')
  const table = screen.getByRole('table')
  const next = screen.getByRole('button', { name: 'Next' })
  const download = screen.getByRole('button', { name: 'Download CSV' })

  fireEvent.click(next)
  expect(requests[1]).toMatchObject({ siteId: 'site-a', from: 10, to: 19 })
  expectSkeleton(2)
  expect(screen.getByRole('table')).toBe(table)
  expect(screen.getByTestId('credit-chart')).toBe(chart)
  expect(download).toBeEnabled()
  expect(screen.queryByText('site-a transaction 1')).not.toBeInTheDocument()
  expect(next).toBeDisabled()
  const previous = screen.getByRole('button', { name: 'Previous' })
  expect(previous).toBeDisabled()
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()

  await settle(1, { data: [row(11), row(12)], count: 12 })
  expect(screen.getByText('site-a transaction 12')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(table.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false')
  expect(previous).toBeEnabled()
  fireEvent.click(previous)
  expectSkeleton(10)
  await settle(2, { data: [row(1)], count: 12 })
})

it('shows an error instead of stale rows when a page fails and can retry that same page', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    render(<CreditUsageHistory />)
    await settle(0, { data: [row(1)], count: 12 })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await settle(1, { data: null, count: null, error: new Error('Unavailable') })
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load credit history')
    expect(screen.queryByText('site-a transaction 1')).not.toBeInTheDocument()
    expect(screen.queryByText('No credit history')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expectSkeleton(2)
    expect(requests[2]).toMatchObject({ siteId: 'site-a', from: 10, to: 19 })
    await settle(2, { data: [row(11), row(12)], count: 12 })
    expect(screen.getByText('site-a transaction 12')).toBeVisible()
  } finally {
    consoleError.mockRestore()
  }
})

it('starts at page one for a new site and ignores a pending result from the previous site', async () => {
  const view = render(<CreditUsageHistory />)
  await settle(0, { data: [row(1)], count: 12 })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  selectSite('site-b')
  view.rerender(<CreditUsageHistory />)
  expectSkeleton(10)
  expect(requests[2]).toMatchObject({ siteId: 'site-b', from: 0, to: 9 })
  await settle(1, { data: [row(11)], count: 12 })
  expectSkeleton(10)
  await settle(2, { data: [], count: 0 })
  expect(screen.getByText('No credit history')).toBeVisible()
})

it('keeps the skeleton visible if a successful read reports that the requested page no longer exists', async () => {
  render(<CreditUsageHistory />)
  await settle(0, { data: [row(1)], count: 12 })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await settle(1, { data: [], count: 1 })
  expectSkeleton(1)
  expect(requests[2]).toMatchObject({ siteId: 'site-a', from: 0, to: 9 })
  await settle(2, { data: [row(1)], count: 1 })
  expect(screen.getByText('site-a transaction 1')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})