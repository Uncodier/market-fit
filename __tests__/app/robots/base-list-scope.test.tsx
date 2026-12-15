import { act, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { RobotsProvider, useRobots } from '@/app/context/RobotsContext'

let mockActor: string | undefined = 'alice'
let mockCheckingSession = false
const mockOrder = jest.fn()
const mockEvents: Array<(payload: unknown) => void> = []
jest.mock('next/navigation', () => ({ usePathname: () => '/robots' }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({ user: mockActor && { id: mockActor }, isLoading: mockCheckingSession }) }))
jest.mock('@/app/hooks/use-robots-permission-revision', () => ({
  useRobotsPermissionRevision: (site: string | null, actor: string | null) => ({ revision: site && actor ? 1 : null, pending: false }),
}))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({
  from: () => ({ select: () => ({ eq: () => ({ order: mockOrder }) }) }),
  channel: () => {
    const channel = { on: (_kind: string, _scope: unknown, cb: (payload: unknown) => void) => { mockEvents.push(cb); return channel }, subscribe: () => channel }
    return channel
  },
  removeChannel: jest.fn(),
}) }))

function List() {
  const { getAllInstances, isLoading } = useRobots()
  return <output aria-busy={isLoading}>{getAllInstances(true).map(r => r.name).join(',')}</output>
}
const row = (name: string) => ({ id: name, name, site_id: 'site', is_archived: false })

it('drops old names on same-site account switches and ignores callbacks from a removed channel', async () => {
  let finish!: (value: unknown) => void
  const cache = new Map()
  const app = () => <SWRConfig value={{ provider: () => cache, keepPreviousData: true, dedupingInterval: 0 }}>
    <RobotsProvider><List /></RobotsProvider>
  </SWRConfig>
  mockOrder.mockResolvedValueOnce({ data: [row('Alice agent')], error: null })
  const view = render(app())
  await screen.findByText('Alice agent')
  const oldEvent = mockEvents[0]
  mockOrder.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  mockActor = 'bob'
  view.rerender(app())
  expect(screen.queryByText('Alice agent')).toBeNull()
  await waitFor(() => expect(mockOrder).toHaveBeenCalledTimes(2))
  await act(async () => { finish({ data: [row('Bob agent')], error: null }) })
  await screen.findByText('Bob agent')
  await act(async () => { oldEvent({ eventType: 'INSERT', new: row('Private old name') }) })
  expect(screen.queryByText(/Private old name/)).toBeNull()
  // The auth provider can still hold a user while the session is being checked.
  mockCheckingSession = true
  view.rerender(app())
  expect(screen.queryByText('Bob agent')).toBeNull()
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  mockActor = undefined
  mockCheckingSession = false
  view.rerender(app())
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  expect(mockEvents).toHaveLength(2)
  expect(mockOrder).toHaveBeenCalledTimes(2)
})