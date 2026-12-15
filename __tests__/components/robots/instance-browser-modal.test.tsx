import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { InstanceBrowserModal } from "@/app/components/robots/InstanceBrowserModal"
import type { RobotInstance } from "@/app/components/robots/instance-browser-model"
import type { RobotDashboardArgs, RobotDashboardSummary } from "@/lib/types/database-robot-dashboard.types"

const mockRpc = jest.fn()
jest.unmock('next/image') // Exercise the actual unoptimized avatar, not a props-to-DOM stub.
let mockActor: string | null = "alice"
let mockSite = "site-a"
let mockRevision: number | null = 1
jest.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: mockRpc }) }))
jest.mock("@/app/components/auth/auth-context", () => ({ useAuthContext: () => ({ user: mockActor && { id: mockActor }, isLoading: false }) }))
jest.mock("@/app/context/robot-dashboard-scope", () => ({ useRobotDashboardScope: () => mockRevision === null ? null : { siteId: mockSite, actorId: mockActor, revision: mockRevision } }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => ({
  'robots.browser.empty': 'No instances found', 'workspaceEmpty.instances.title': 'No instances yet',
} as Record<string, string>)[key] || '' }) }))

const id = (i: number) => `instance-${String(i).padStart(2, "0")}`
const active = Array.from({ length: 53 }, (_, i) => ({ id: id(i), name: i === 52 ? "Café report" : `Robot ${i}` }))
const instances: RobotInstance[] = [...active, { id: "archived", name: "Archived robot", is_archived: true }]
const calls = () => mockRpc.mock.calls.map(([, args]) => args as RobotDashboardArgs)
const previews = () => calls().filter(args => args.p_include_messages)
const counts = () => calls().filter(args => args.p_include_counts && !args.p_include_messages)

function result(args: RobotDashboardArgs, author = "User") {
  const data = args.p_instance_ids.map((instance_id): RobotDashboardSummary => {
    const last = instance_id === id(52)
    const archived = instance_id === "archived"
    const message = { created_at: "2026-01-01", message: `${author} ${instance_id}`, attachment_count: 1, attachment_name: "brief.pdf" }
    return {
      instance_id,
      node_count: args.p_include_nodes ? (last ? 1001 : 1) : null,
      workflow_count: args.p_include_nodes ? (last ? 2 : 0) : null,
      asset_count: args.p_include_counts ? (last || archived ? 4 : 0) : null,
      requirement_count: args.p_include_counts ? (last ? 7 : 0) : null,
      avatar_path: args.p_include_avatar ? `https://assets.example/${instance_id}.png` : null,
      user_message: args.p_include_messages && !archived ? message : null,
      agent_message: args.p_include_messages ? { ...message, message: "Agent status", attachment_count: 2, attachment_name: null } : null,
      recent_assets: null,
    }
  })
  return { data, error: null }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function open(initial: Partial<React.ComponentProps<typeof InstanceBrowserModal>> = {}) {
  const props = { isOpen: true, siteId: "site-a", instances, onSelect: jest.fn(), onClose: jest.fn(), onDelete: jest.fn(), ...initial }
  const view = render(<InstanceBrowserModal {...props} />)
  return { ...props, update: (patch: Partial<typeof props>) => view.rerender(<InstanceBrowserModal {...props} {...patch} />) }
}

const tab = (prefix: string) => screen.getByRole("tab", { name: new RegExp(`^${prefix} `) })
const selectTab = (prefix: string) => fireEvent.mouseDown(tab(prefix), { button: 0 })
const robotRow = (name: string) => screen.getByRole("row", { name: new RegExp(name) })

beforeEach(() => {
  mockActor = "alice"; mockSite = "site-a"; mockRevision = 1
  mockRpc.mockReset().mockImplementation((_name, args: RobotDashboardArgs) => Promise.resolve(result(args)))
})

it("batches all active classifications but only enriches the displayed page, retaining pagination through the final stats batch", async () => {
  const delayed = deferred<ReturnType<typeof result>>()
  mockRpc.mockImplementation((_name, args: RobotDashboardArgs) => args.p_include_counts && args.p_instance_ids.includes(id(52))
    ? delayed.promise : Promise.resolve(result(args)))
  const modal = open({ isOpen: false })
  await act(async () => {})
  expect(mockRpc).not.toHaveBeenCalled()
  modal.update({ isOpen: true })
  await screen.findByTitle(`User ${id(0)} [Attachment: brief.pdf]`)
  expect(previews().map(a => a.p_instance_ids)).toEqual([active.slice(0, 25).map(instance => instance.id)])
  expect(counts().map(a => a.p_instance_ids.length)).toEqual([50, 3])
  expect(counts().flatMap(a => a.p_instance_ids)).toEqual(active.map(instance => instance.id))
  expect(tab("Files")).toHaveTextContent("—") // the only matching file is in the pending chunk
  fireEvent.click(screen.getByRole("button", { name: "2" }))
  await screen.findByTitle(`User ${id(25)} [Attachment: brief.pdf]`)
  await act(async () => delayed.resolve(result(counts()[1])))
  expect(tab("Files")).toHaveTextContent("Files1")
  expect(tab("Nodes")).toHaveTextContent("Nodes1")
  expect(tab("Workflows")).toHaveTextContent("Workflows1")
  expect(tab("Requirements")).toHaveTextContent("Requirements1")
  expect(screen.getByTitle("Robot 25")).toBeVisible()
  expect(screen.queryByTitle("Robot 0")).toBeNull()
  expect(within(robotRow("Robot 25")).getAllByRole("cell").slice(2, 6).map(cell => cell.textContent)).toEqual(["1", "0", "0", "0"])
  expect(previews()[1].p_instance_ids).toEqual(active.slice(25, 50).map(instance => instance.id))
  modal.update({ isOpen: true, instances: instances.map(instance => ({ ...instance })) })
  await act(async () => {})
  expect(mockRpc).toHaveBeenCalledTimes(4)
  expect(screen.getByTitle("Robot 25")).toBeVisible()

  selectTab("Files")
  await screen.findByTitle(`User ${id(52)} [Attachment: brief.pdf]`)
  expect(screen.getByText("1 of 54 instances")).toBeVisible()
  expect(within(robotRow("Café report")).getAllByRole("cell").slice(2, 6).map(cell => cell.textContent)).toEqual(["1001", "2", "4", "7"])
  expect(robotRow("Café report").querySelector("img")).toHaveAttribute("src", `https://assets.example/${id(52)}.png`)
  expect(previews()[2].p_instance_ids).toEqual([id(52)])
  expect(calls().every(a => a.p_site_id === "site-a" && !a.p_include_recent_assets && !a.p_instance_ids.includes("archived"))).toBe(true)
  expect(counts().every(a => a.p_include_nodes && !a.p_include_avatar)).toBe(true)
  expect(previews().every(a => a.p_include_avatar && !a.p_include_nodes && !a.p_include_counts)).toBe(true)

  selectTab("Archived")
  await screen.findByTitle("Agent status [2 attachments]")
  expect(previews().at(-1)).toMatchObject({ p_instance_ids: ["archived"], p_include_nodes: true, p_include_counts: true, p_include_avatar: true, p_include_recent_assets: false })
  expect(within(robotRow("Archived robot")).getByText("4")).toBeVisible()
  expect(tab("All")).toHaveTextContent("All53")
  expect(tab("Archived")).toHaveTextContent("Archived1")
  fireEvent.click(within(robotRow("Archived robot")).getByRole("button", { name: "Delete instance" }))
  expect(modal.onDelete).toHaveBeenCalledWith({ id: "archived", name: "Archived robot" })
  expect(modal.onSelect).not.toHaveBeenCalled()
  fireEvent.click(robotRow("Archived robot"))
  expect(modal.onSelect).toHaveBeenCalledWith("archived")
  expect(modal.onClose).toHaveBeenCalledTimes(1)
})

it("shows a failed classification instead of false zero badges or a false empty tab; retry preserves the filter and search", async () => {
  let fail = true
  mockRpc.mockImplementation((_name, args: RobotDashboardArgs) => Promise.resolve(args.p_include_counts && fail
    ? { data: null, error: { code: "57014" } } : result(args)))
  open({ instances: [active[0], active[52]] })
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load instance counts.")
  selectTab("Requirements")
  expect(tab("Requirements")).toHaveTextContent("—")
  expect(screen.queryByText("No instances found")).toBeNull()
  expect(screen.getByTitle("Robot 0")).toBeVisible() // Unknown counts must not hide usable base rows.
  fireEvent.change(screen.getByPlaceholderText("Search instances..."), { target: { value: "cafe" } })
  fail = false
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  await waitFor(() => expect(tab("Requirements")).toHaveTextContent("Requirements1"))
  expect(screen.getByTitle("Café report")).toBeVisible()
  expect(screen.queryByRole("alert")).toBeNull()
  expect(tab("Requirements")).toHaveAttribute("aria-selected", "true")
  expect(screen.getByPlaceholderText("Search instances...")).toHaveValue("cafe")
  expect(tab("All")).toHaveTextContent("All2")
  expect(counts()).toHaveLength(2)
  await act(async () => { fireEvent.change(screen.getByPlaceholderText("Search instances..."), { target: { value: "missing" } }) })
  expect(screen.getByText("No instances found")).toBeVisible()
  expect(tab("Requirements")).toHaveTextContent("Requirements1")
})

it("retires in-flight page details on close; reopens fresh and clears old-account/site data synchronously", async () => {
  const args = { instances: [active[0]] }
  const stale = deferred<ReturnType<typeof result>>()
  let signal: AbortSignal | undefined
  let pending = true
  mockRpc.mockImplementation((_name, a: RobotDashboardArgs) => {
    if (a.p_include_messages && pending) return { abortSignal(s: AbortSignal) { signal = s; return stale.promise } }
    return Promise.resolve(result(a, `${mockActor}/${a.p_site_id}`))
  })
  const modal = open(args)
  await waitFor(() => expect(signal).toBeDefined())
  modal.update({ isOpen: false })
  expect(signal?.aborted).toBe(true)
  pending = false
  modal.update({ isOpen: true })
  const preview = (who: string) => `${who} ${id(0)} [Attachment: brief.pdf]`
  await screen.findByTitle(preview("alice/site-a"))
  await act(async () => stale.resolve(result(previews()[0], "stale")))
  expect(screen.queryByTitle(preview("stale"))).toBeNull()
  expect(counts()).toHaveLength(2)
  mockActor = "bob"; mockSite = "site-b"
  modal.update({ siteId: "site-b" })
  expect(screen.queryByTitle(preview("alice/site-a"))).toBeNull()
  await screen.findByTitle(preview("bob/site-b"))
  mockActor = null
  modal.update({ siteId: "site-b" })
  expect(screen.queryByTitle(preview("bob/site-b"))).toBeNull()
  await act(async () => {})
  expect(previews()).toHaveLength(3)
})

it("recovers page details without reloading all counts and honors explicit refreshes with unchanged IDs", async () => {
  let fail = true
  let author = "First"
  mockRpc.mockImplementation((_name, args: RobotDashboardArgs) => Promise.resolve(args.p_include_messages && fail
    ? { data: null, error: { code: "57014" } } : result(args, author)))
  const modal = open({ instances: [active[52]] })
  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent("Could not load instance details.")
  expect(screen.getByText("1001")).toBeVisible()
  expect(tab("Files")).toHaveTextContent("Files1")
  fail = false
  fireEvent.click(within(alert).getByRole("button", { name: "Retry" }))
  await screen.findByTitle(`First ${id(52)} [Attachment: brief.pdf]`)
  expect(previews()).toHaveLength(2)
  expect(counts()).toHaveLength(1)
  author = "Updated"
  modal.update({ refreshVersion: 1 })
  await screen.findByTitle(`Updated ${id(52)} [Attachment: brief.pdf]`)
  expect(counts()).toHaveLength(2)
})

it("changes page size before fetching previews, never requesting off-page details", async () => {
  Element.prototype.scrollIntoView = jest.fn() // Radix moves keyboard focus into the listbox.
  open()
  await screen.findByTitle(`User ${id(0)} [Attachment: brief.pdf]`)
  fireEvent.click(screen.getByRole("button", { name: "3" }))
  await screen.findByTitle(`User ${id(52)} [Attachment: brief.pdf]`)
  const trigger = screen.getByRole("combobox")
  fireEvent.keyDown(trigger, { key: "Enter" })
  const option = await screen.findByRole("option", { name: "50" })
  fireEvent.keyDown(option, { key: "Enter" })
  await screen.findByTitle(`User ${id(49)} [Attachment: brief.pdf]`)
  expect(screen.getByTitle("Robot 0")).toBeVisible()
  expect(previews().at(-1)?.p_instance_ids).toEqual(active.slice(0, 50).map(instance => instance.id))
  expect(previews()).toHaveLength(3)
  expect(counts()).toHaveLength(2)
})

it('sorts before choosing the page, including the shared touch/keyboard sort control', async () => {
  const items = Array.from({ length: 31 }, (_, i) => ({ id: id(i), name: `Robot ${String(i).padStart(2, '0')}` }))
  open({ instances: items })
  await screen.findByTitle(`User ${id(0)} [Attachment: brief.pdf]`)
  fireEvent.click(screen.getByRole('button', { name: '2' }))
  await screen.findByTitle(`User ${id(25)} [Attachment: brief.pdf]`)
  const sort = screen.getByRole('group', { name: 'Sort by' })
  fireEvent.click(within(sort).getByRole('button', { name: 'Sort by' }))
  fireEvent.click(within(sort).getByRole('button', { name: 'Name (Z-A)' }))
  await screen.findByTitle(`User ${id(6)} [Attachment: brief.pdf]`)
  const rows = screen.getAllByRole('row').slice(1)
  expect(rows).toHaveLength(25)
  expect(within(rows[0]).getByTitle('Robot 30')).toBeVisible()
  expect(within(rows[24]).getByTitle('Robot 06')).toBeVisible()
  expect(screen.queryByTitle('Robot 05')).toBeNull()
  // Six rows were already on page 2. The new sort must not request the other page.
  expect(previews().at(-1)?.p_instance_ids).toEqual(items.slice(6, 25).map(r => r.id))
  expect(counts()).toHaveLength(1)
})

it('distinguishes a new workspace from an empty search without starting any reads', () => {
  open({ instances: [] })
  expect(screen.getByText('No instances yet').closest('[data-empty-card]')).toHaveAttribute('data-empty-card', 'fancy')
  expect(screen.queryByText('No instances found')).toBeNull()
  expect(mockRpc).not.toHaveBeenCalled()
})
