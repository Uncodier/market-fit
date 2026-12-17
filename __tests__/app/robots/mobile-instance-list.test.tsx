import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MobileInstanceList } from "@/app/robots/mobile-instance-list"
import { localeMessages } from "@/app/context/locale-catalog"
import { previewRequestFixture } from './preview-request-fixture'

let mockError: string | null = null
let mockRevision = 1
let mockPreview: ReturnType<typeof previewRequestFixture>
jest.mock('@/app/robots/mobile-instance-screens.module.css', () => ({ list: 'list' }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: { id: 'member' }, isLoading: false }) }))
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => ({ siteId: 'site-a', actorId: 'member', revision: mockRevision }) }))
jest.mock('@/lib/supabase/client', () => ({ createClient: () => mockPreview.client }))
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
  mockPreview = previewRequestFixture()
})
afterEach(() => expect(mockPreview.unexpected).toEqual([]))

test("renders a searchable screen, not a modal, and opens the selected instance", async () => {
  render(<MobileInstanceList {...props} />)
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  fireEvent.change(screen.getByPlaceholderText("Search instances..."), { target: { value: "Support" } })
  expect(screen.queryByText("Research")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: /^Support/ }))
  expect(select).toHaveBeenCalledWith("two")
  await act(async () => {})
})

test.each([['Settings', 'settings'], ['Rename', 'rename']])("opens %s for the chosen instance without navigating", async (label, mode) => {
  const open = jest.fn()
  render(<MobileInstanceList {...props} setInstanceDialog={open} />)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Support' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
  expect(open.mock.calls).toEqual([[{ mode, id: 'two' }]])
  expect(select).not.toHaveBeenCalled()
  await act(async () => {})
})

test('reads only avatars for the ten displayed rows, searches all 426 instances and invalidates an unchanged page after a member update', async () => {
  const instances = Array.from({ length: 426 }, (_, i) => ({ ...props.tabInstances[0], id: `r${i}`, name: `Agent ${i}` }))
  const list = () => <MobileInstanceList {...props} tabInstances={instances} />
  const view = render(list())
  const imageFor = (id: string) => [...view.container.querySelectorAll('img')].find(img =>
    decodeURIComponent(img.src).includes(`https://example.test/${id}.png`)) ?? null
  const ids = (first: number, n: number) => instances.slice(first, first + n).map(row => row.id)
  await waitFor(() => expect(imageFor('r0')).toBeInTheDocument())
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(1)
  mockPreview.expectRead(0, ids(0, 10))
  expect(screen.getAllByRole('listitem')).toHaveLength(10)
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(imageFor('r10')).toBeInTheDocument())
  expect(imageFor('r0')).toBeNull()
  mockPreview.expectRead(1, ids(10, 10))
  fireEvent.change(screen.getByPlaceholderText('Search instances...'), { target: { value: 'Agent 425' } })
  await waitFor(() => expect(imageFor('r425')).toBeInTheDocument())
  mockPreview.expectRead(2, ['r425'])
  fireEvent.click(screen.getByRole('button', { name: /^Agent 425/ }))
  expect(select).toHaveBeenCalledWith('r425')
  mockRevision++
  mockPreview.rows.mockReturnValueOnce([])
  view.rerender(list())
  expect(imageFor('r425')).toBeNull()
  await act(async () => {})
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(4)
  mockPreview.expectRead(3, ['r425'])
  expect(imageFor('r425')).toBeNull()
  fireEvent.change(screen.getByPlaceholderText('Search instances...'), { target: { value: 'No such agent' } })
  expect(screen.getByText('No instances found')).toBeVisible()
  await act(async () => {})
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(4)
})

test('keeps selection available during a preview failure and retries just the page, not the base list', async () => {
  mockPreview.rows.mockImplementationOnce(() => { throw new TypeError('Offline') })
  const view = render(<MobileInstanceList {...props} />)
  expect(await screen.findByText('Instance previews are unavailable.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Support/ }))
  expect(select).toHaveBeenCalledWith('two')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(2))
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(2)
  mockPreview.expectRead(0, ['one', 'two'])
  mockPreview.expectRead(1, ['one', 'two'])
  expect(refresh).not.toHaveBeenCalled()
  mockError = 'Read failed'
  view.rerender(<MobileInstanceList {...props} refreshCount={2} />)
  await act(async () => {})
  expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(2)
  expect(view.container.querySelectorAll('img')).toHaveLength(0)
})

test('reuses page previews on focus for 60 seconds, then refreshes the page in one read', async () => {
  const start = Date.now()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(start)
  try {
    mockPreview.rows.mockReturnValueOnce([{ id: 'one', avatar: [] }])
    const view = render(<MobileInstanceList {...props} />)
    await act(async () => {})
    mockPreview.expectRead(0, ['one', 'two'])
    expect(view.container.querySelectorAll('img')).toHaveLength(0)

    clock.mockReturnValue(start + 59_999)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(1)

    clock.mockReturnValue(start + 60_000)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(view.container.querySelectorAll('img')).toHaveLength(2)
    expect(mockPreview.fetchPreview).toHaveBeenCalledTimes(2)
    mockPreview.expectRead(1, ['one', 'two'])
  } finally { clock.mockRestore() }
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