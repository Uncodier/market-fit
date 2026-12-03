import { act, render, screen } from '@testing-library/react'
import { ActiveExperimentsWidget } from '@/app/components/dashboard/active-experiments-widget'

let mockSite = { id: 'first' }
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/app/context/WidgetContext', () => ({ useWidgetContext: () => ({ shouldExecuteWidgets: true }) }))
jest.mock('@/app/components/dashboard/base-kpi-widget', () => ({ BaseKpiWidget: ({ isLoading, value }: {
  isLoading: boolean; value: string
}) => <span>{isLoading ? 'Loading' : value}</span> }))

it('discards a retired site response without clearing the new loading state', async () => {
  let finishOld!: (data: unknown) => void
  let finishNew!: (data: unknown) => void
  const transport = fetch as jest.Mock
  transport.mockReset().mockResolvedValueOnce({ ok: true, json: () => new Promise(resolve => { finishOld = resolve }) })
    .mockResolvedValueOnce({ ok: true, json: () => new Promise(resolve => { finishNew = resolve }) })
  const view = render(<ActiveExperimentsWidget />)
  await act(async () => {})
  mockSite = { id: 'second' }
  view.rerender(<ActiveExperimentsWidget />)
  await act(async () => { finishOld({ actual: 11 }) })
  expect(transport.mock.calls[0][1].signal.aborted).toBe(true)
  expect(screen.getByText('Loading')).toBeInTheDocument()
  await act(async () => { finishNew({ actual: 22 }) })
  expect(screen.getByText('22')).toBeInTheDocument()
})