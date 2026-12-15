import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MobileInstanceList } from "@/app/robots/mobile-instance-list"
import { localeMessages } from "@/app/context/locale-catalog"
import type { RobotDashboardArgs } from '@/lib/types/database-robot-dashboard.types'

let mockError: string | null = null
let mockRevision = 1
const mockRpc = jest.fn()
jest.mock('@/app/robots/mobile-instance-screens.module.css', () => ({ list: 'list' }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: { id: 'member' }, isLoading: false }) }))
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => ({ siteId: 'site-a', actorId: 'member', revision: mockRevision }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({
  t: (key: string) => localeMessages.en[key] ?? key,
}) }))
jest.mock("@/app/context/RobotsContext", () => ({ useRobots: () => ({ error: mockError }) }))
const select = jest.fn()
const refresh = jest.fn()
const props = {
  tabInstances: [
    { id: "one", name: "Research", status: "running" },
    { id: "two", name: "Support", status: "stopped" },
  ], isSiteContextReady: true, refreshCount: 1, isLoadingRobots: false,
  t: (key: string) => localeMessages.en[key] ?? key,
  handleCreateNewInstance: jest.fn(), refreshRobots: refresh,
  currentSite: { id: "site-a" }, onSelect: select,
} as unknown as React.ComponentProps<typeof MobileInstanceList>
beforeEach(() => {
  mockError = null; mockRevision = 1; jest.clearAllMocks()
  mockRpc.mockReset().mockImplementation((_fn, args: RobotDashboardArgs) => Promise.resolve({
    data: args.p_instance_ids.map(instance_id => ({ instance_id, avatar_path: `https://example.test/${instance_id}.png` })), error: null,
  }))
})

test("renders a searchable screen, not a modal, and opens the selected instance", async () => {
  render(<MobileInstanceList {...props} />)
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  fireEvent.change(screen.getByPlaceholderText("Search instances..."), { target: { value: "Support" } })
  expect(screen.queryByText("Research")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: /^Support/ }))
  expect(select).toHaveBeenCalledWith("two")
  await act(async () => {})
})

test("opens the member editor for the chosen instance without navigating", async () => {
  const edit = jest.fn(), open = jest.fn()
  render(<MobileInstanceList {...props} setEditingInstanceId={edit} setEditingName={jest.fn()} setIsEditModalOpen={open} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit instance: Support' }))
  expect(edit).toHaveBeenCalledWith('two'); expect(open).toHaveBeenCalledWith(true); expect(select).not.toHaveBeenCalled()
  await act(async () => {})
})

test('reads only avatars for the ten displayed rows, searches all 426 instances and invalidates an unchanged page after a member update', async () => {
  const instances = Array.from({ length: 426 }, (_, i) => ({ ...props.tabInstances[0], id: `r${i}`, name: `Agent ${i}` }))
  const list = () => <MobileInstanceList {...props} tabInstances={instances} />
  const view = render(list())
  const imageFor = (id: string) => [...view.container.querySelectorAll('img')].find(img =>
    decodeURIComponent(img.src).includes(`https://example.test/${id}.png`)) ?? null
  const args = (first: number, n: number) => ({ p_site_id: 'site-a', p_instance_ids: instances.slice(first, first + n).map(row => row.id),
    p_include_avatar: true, p_include_counts: false, p_include_messages: false, p_include_recent_assets: false, p_include_nodes: false })
  await waitFor(() => expect(imageFor('r0')).toBeInTheDocument())
  expect(mockRpc.mock.calls).toEqual([['get_robot_dashboard_summaries', args(0, 10)]])
  expect(screen.getAllByRole('listitem')).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(imageFor('r10')).toBeInTheDocument())
  expect(imageFor('r0')).toBeNull()
  expect(mockRpc.mock.calls[1][1]).toEqual(args(10, 10))
  fireEvent.change(screen.getByPlaceholderText('Search instances...'), { target: { value: 'Agent 425' } })
  await waitFor(() => expect(imageFor('r425')).toBeInTheDocument())
  expect(mockRpc.mock.calls[2][1]).toEqual(args(425, 1))
  fireEvent.click(screen.getByRole('button', { name: /^Agent 425/ }))
  expect(select).toHaveBeenCalledWith('r425')
  mockRevision++
  mockRpc.mockResolvedValueOnce({ data: [], error: null })
  view.rerender(list())
  expect(imageFor('r425')).toBeNull()
  await act(async () => {})
  expect(mockRpc.mock.calls).toHaveLength(4)
  expect(imageFor('r425')).toBeNull()
  fireEvent.change(screen.getByPlaceholderText('Search instances...'), { target: { value: 'No such agent' } })
  expect(screen.getByText('No instances found')).toBeVisible()
  await act(async () => {})
  expect(mockRpc.mock.calls).toHaveLength(4)
})

test('keeps selection available during a preview failure and retries just the page, not the base list', async () => {
  mockRpc.mockResolvedValueOnce({ error: { message: 'Offline' }, data: null })
  const view = render(<MobileInstanceList {...props} />)
  expect(await screen.findByText('Instance previews are unavailable.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Support/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(2))
  expect(mockRpc.mock.calls).toHaveLength(2)
  expect(mockRpc.mock.calls[1]).toEqual(mockRpc.mock.calls[0])
  expect(refresh).not.toHaveBeenCalled()
  mockError = 'Read failed'
  view.rerender(<MobileInstanceList {...props} refreshCount={2} />)
  await act(async () => {})
  expect(mockRpc.mock.calls).toHaveLength(2)
  expect(view.container.querySelectorAll('img')).toHaveLength(0)
})

test("distinguishes loading, empty results and errors", () => {
  const view = render(<MobileInstanceList {...props} tabInstances={[]} isLoadingRobots />)
  expect(screen.getByRole("status", { name: "Loading instances" })).toBeInTheDocument()
  view.rerender(<MobileInstanceList {...props} tabInstances={[]} />)
  expect(screen.getByText("No instances yet")).toBeInTheDocument()
  mockError = "Read failed"
  view.rerender(<MobileInstanceList {...props} tabInstances={[]} />)
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load instances")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(refresh).toHaveBeenCalledWith("site-a")
})