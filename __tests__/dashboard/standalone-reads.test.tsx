import { act, render, screen } from '@testing-library/react'
import { TotalCostsWidget } from '@/app/components/dashboard/costs/total-costs-widget'
import { ActiveExperimentsWidget } from '@/app/components/dashboard/active-experiments-widget'

let mockSite = { id: 'first' }
const mockUser = { id: 'manager' }
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock('@/app/context/WidgetContext', () => ({ useWidgetContext: () => ({ shouldExecuteWidgets: true }) }))
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/app/components/dashboard/base-kpi-widget', () => ({ BaseKpiWidget: ({ value, isLoading }: {
  value: string; isLoading: boolean
}) => <span>{isLoading ? 'Loading' : value}</span> }))

const transport = fetch as jest.Mock
const body = (value: number) => ({ totalCosts: { formattedActual: `${value}`, percentChange: 0 } })
const busy = { ok: false, status: 503, headers: new Headers({ 'Retry-After': '1' }) }
beforeEach(() => { transport.mockReset(); mockSite = { id: 'first' }; jest.useFakeTimers() })
afterEach(() => jest.useRealTimers())

it('waits for Retry-After and recovers the same scoped cost read', async () => {
  transport.mockResolvedValueOnce(busy).mockResolvedValueOnce({ ok: true, json: async () => body(7) })
  render(<TotalCostsWidget />)
  await act(async () => { await jest.advanceTimersByTimeAsync(999) })
  expect(transport).toHaveBeenCalledTimes(1)
  await act(async () => { await jest.advanceTimersByTimeAsync(1) })
  expect(transport.mock.calls[1]).toEqual(transport.mock.calls[0])
  expect(screen.getByText('$7')).toBeInTheDocument()
})

it('does not commit a retired body or clear its replacement’s loading state', async () => {
  let finish!: (data: unknown) => void
  transport.mockResolvedValueOnce({ ok: true, json: () => new Promise(resolve => { finish = resolve }) })
    .mockResolvedValueOnce(busy).mockResolvedValueOnce({ ok: true, json: async () => body(9) })
  const view = render(<TotalCostsWidget />)
  await act(async () => {})
  mockSite = { id: 'second' }
  view.rerender(<TotalCostsWidget />)
  await act(async () => { finish(body(4)) })
  expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
  expect(screen.getByText('Loading')).toBeInTheDocument()
  await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
  expect(screen.getByText('$9')).toBeInTheDocument()
})

it('cancels a pending retry on unmount', async () => {
  transport.mockResolvedValue(busy)
  const view = render(<TotalCostsWidget />)
  await act(async () => {})
  view.unmount()
  await act(async () => { await jest.advanceTimersByTimeAsync(5000) })
  expect(transport).toHaveBeenCalledTimes(1)
})

it('does not replay an active-experiments GET which can create KPI rows', async () => {
  transport.mockResolvedValue(busy)
  render(<ActiveExperimentsWidget />)
  await act(async () => { await jest.advanceTimersByTimeAsync(5000) })
  expect(transport.mock.calls[0][0]).toContain('userId=manager')
  expect(transport).toHaveBeenCalledTimes(1)
})