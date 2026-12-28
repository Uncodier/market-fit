import React, { StrictMode } from "react"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { usePathname, useSearchParams } from "next/navigation"
import { DynamicShortcuts } from "@/app/components/navigation/DynamicShortcuts"
import { loadShortcuts, loadShortcutsFromLocalStorage, saveShortcuts, SHORTCUTS_UPDATED_EVENT } from "@/app/components/navigation/shortcut-storage"
import type { ShortcutRecord } from "@/app/components/navigation/shortcut-types"

let mockUserId = "user-a"
let mockSiteId = "site-a"
let mockLoading = false
let mockSlots = 10
let mockScreenAccess: { isReady: boolean; canAccessNavKey: (key: string) => boolean } | null = null
jest.mock("@/app/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: mockUserId }, isLoading: mockLoading }) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: mockSiteId }, isLoading: mockLoading }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => mockScreenAccess }))
jest.mock("@/app/components/navigation/use-shortcut-slot-count", () => ({ useShortcutSlotCount: () => mockSlots }))
jest.mock("@/app/components/navigation/use-sidebar-nav-keys", () => ({ setVisibleSidebarShortcutKeys: jest.fn() }))
jest.mock("@/app/components/navigation/shortcut-storage", () => ({
  loadShortcuts: jest.fn(), loadShortcutsFromLocalStorage: jest.fn(), saveShortcuts: jest.fn(), SHORTCUTS_UPDATED_EVENT: "shortcuts-updated",
}))
jest.mock("@/app/components/navigation/SortableShortcutItem", () => ({
  SortableShortcutItem: ({ id, isActive, linkHref, onPinnedChange, canRemove, onRemove }: {
    id: string; isActive: boolean; linkHref: string; onPinnedChange: (id: string, pinned: boolean) => void; canRemove: boolean; onRemove: (id: string) => void
  }) => <div>{isActive && <a href={linkHref} aria-current="page">{id}</a>}<button onClick={() => onPinnedChange(id, true)}>pin {id}</button>{canRemove && <button onClick={() => onRemove(id)}>remove {id}</button>}</div>,
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const initial: ShortcutRecord[] = [{ id: "leads", pinned: false }]
const view = (isMobile = false) => <StrictMode><DynamicShortcuts isCollapsed={false} isMobile={isMobile} /></StrictMode>
function route(path: string, query = "") {
  jest.mocked(usePathname).mockReturnValue(path)
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as ReturnType<typeof useSearchParams>)
}
async function flush() { await act(async () => { await Promise.resolve() }) }

beforeEach(() => {
  jest.clearAllMocks()
  mockUserId = "user-a"; mockSiteId = "site-a"; mockLoading = false
  mockSlots = 10
  mockScreenAccess = null
  route("/robots")
  jest.mocked(loadShortcuts).mockResolvedValue(initial)
  jest.mocked(loadShortcutsFromLocalStorage).mockReturnValue(initial)
  jest.mocked(saveShortcuts).mockResolvedValue(undefined)
})

it("does not save hydration, including prepared defaults, StrictMode and unmount", async () => {
  const load = deferred<ShortcutRecord[]>()
  jest.mocked(loadShortcuts).mockReturnValue(load.promise)
  const { unmount } = render(view())
  expect(saveShortcuts).not.toHaveBeenCalled()
  await act(async () => { load.resolve(initial) })
  expect(screen.getByText("pin reportOverview")).toBeInTheDocument()
  expect(saveShortcuts).not.toHaveBeenCalled()
  unmount()
  expect(saveShortcuts).not.toHaveBeenCalled()
})

it.each([true, false])("hides the entire pinned section when access filters out every pin (collapsed: %s)", async isCollapsed => {
  mockScreenAccess = { isReady: true, canAccessNavKey: key => key === "leads" }
  render(<DynamicShortcuts isCollapsed={isCollapsed} />)
  await flush()

  expect(screen.queryByTitle("Drag apps here to pin them")).not.toBeInTheDocument()
  expect(screen.queryByRole("region", { name: "Pinned apps" })).not.toBeInTheDocument()
  expect(saveShortcuts).not.toHaveBeenCalled()

  fireEvent.click(screen.getByText("pin leads"))
  const pinned = screen.getByRole("region", { name: "Pinned apps" })
  expect(within(pinned).getByText("pin leads")).toBeInTheDocument()
  expect(within(pinned).queryByText("pin reportOverview")).not.toBeInTheDocument()
  expect(within(pinned).queryByText("pin records")).not.toBeInTheDocument()
})

it("waits for screen access before displaying or saving shortcuts", async () => {
  route("/campaigns")
  mockScreenAccess = { isReady: false, canAccessNavKey: () => true }
  const { rerender } = render(view())
  await flush()
  expect(screen.queryByRole("region", { name: "Pinned apps" })).not.toBeInTheDocument()
  expect(screen.queryByText("pin leads")).not.toBeInTheDocument()

  mockScreenAccess = { isReady: true, canAccessNavKey: key => key === "records" }
  rerender(view())
  await flush()
  expect(screen.getByText("pin records")).toBeInTheDocument()
  expect(screen.queryByText("pin reportOverview")).not.toBeInTheDocument()
  expect(saveShortcuts).not.toHaveBeenCalled()
})

it("keeps the drop target when the user explicitly unpins all apps", async () => {
  jest.mocked(loadShortcuts).mockResolvedValue([
    { id: "reportOverview", pinned: false }, { id: "records", pinned: false },
  ])
  render(view())
  await flush()
  expect(screen.getByTitle("Drag apps here to pin them")).toBeInTheDocument()
})

it("moves a pinned app below Workspace and above recents without duplicating it", async () => {
  const fixedShortcuts = <a href="/robots">AI Workspace</a>
  render(<DynamicShortcuts isCollapsed={false} fixedShortcuts={fixedShortcuts} />)
  await flush()

  const pinned = screen.getByRole("region", { name: "Pinned apps" })
  const workspace = screen.getByRole("link", { name: "AI Workspace" })
  expect(pinned.previousElementSibling).toContainElement(workspace)
  expect(pinned.nextElementSibling).toContainElement(screen.getByRole("button", { name: "pin leads" }))

  fireEvent.click(screen.getByRole("button", { name: "pin leads" }))
  expect(within(pinned).getByRole("button", { name: "pin leads" })).toBeInTheDocument()
  expect(screen.getAllByRole("button", { name: "pin leads" })).toHaveLength(1)
  expect(saveShortcuts).toHaveBeenLastCalledWith("user-a", "site-a", expect.arrayContaining([{ id: "leads", pinned: true }]))
})

it("defaults Records to pinned, remembers removal, and only adds it to recents on a later visit", async () => {
  route("/records")
  const first = render(view())
  await flush()
  const pinned = () => screen.getByRole("region", { name: "Pinned apps" })
  expect(within(pinned()).queryByText("remove reportOverview")).not.toBeInTheDocument()
  fireEvent.click(within(pinned()).getByText("remove records"))
  mockSlots = 7; first.rerender(view()); await flush()
  expect(screen.queryByText("pin records")).not.toBeInTheDocument()

  const saved = jest.mocked(saveShortcuts).mock.lastCall![2]
  first.unmount()
  jest.mocked(loadShortcuts).mockResolvedValue(saved)
  const { rerender } = render(view())
  await flush()
  expect(screen.queryByText("pin records")).not.toBeInTheDocument()

  route("/robots"); rerender(view()); await flush()
  route("/records"); rerender(view()); await flush()
  expect(screen.getByRole("link", { current: "page" })).toHaveAttribute("href", "/records")
  expect(within(pinned()).queryByText("pin records")).not.toBeInTheDocument()
  fireEvent.click(screen.getByText("pin records"))
  expect(within(pinned()).getByText("remove records")).toBeInTheDocument()
})

it("leaves a saved unpinned Records shortcut in recents without duplicating it", async () => {
  jest.mocked(loadShortcuts).mockResolvedValue([{ id: "records", pinned: false }])
  render(view()); await flush()
  expect(screen.getAllByText("pin records")).toHaveLength(1)
  expect(within(screen.getByRole("region", { name: "Pinned apps" })).queryByText("pin records")).not.toBeInTheDocument()
  expect(saveShortcuts).not.toHaveBeenCalled()
})

it("fills the measured mobile slots with open modules after leaving room for fixed shortcuts", async () => {
  mockSlots = 6
  const history = [
    { id: "catalog", pinned: true }, { id: "leads", pinned: false },
    { id: "chat", pinned: true }, { id: "sales", pinned: false },
    { id: "campaigns", pinned: false }, { id: "deals", pinned: false },
  ]
  jest.mocked(loadShortcuts).mockResolvedValue(history)
  const { rerender } = render(view(true))
  await flush()
  const shown = () => screen.getAllByRole("button", { name: /^pin / }).map(button => button.textContent)
  expect(shown()).toEqual(["pin reportOverview", "pin catalog", "pin chat", "pin records", "pin leads", "pin sales"])
  expect(screen.queryByRole("button", { name: "pin inventory" })).not.toBeInTheDocument()
  expect(saveShortcuts).not.toHaveBeenCalled()

  route("/deals")
  rerender(view(true))
  await flush()
  expect(shown()).toEqual(["pin reportOverview", "pin catalog", "pin chat", "pin records", "pin deals", "pin leads"])
  expect(saveShortcuts).toHaveBeenLastCalledWith("user-a", "site-a", expect.arrayContaining(history))

  fireEvent.click(screen.getByRole("button", { name: "pin deals" }))
  expect(shown()).toEqual(["pin reportOverview", "pin deals", "pin catalog", "pin chat", "pin records", "pin leads"])
  mockSlots = 8
  rerender(view(true))
  expect(shown()).toEqual(["pin reportOverview", "pin deals", "pin catalog", "pin chat", "pin records", "pin leads", "pin sales", "pin campaigns"])
  mockSlots = 2
  rerender(view(true))
  expect(shown()).toEqual(["pin reportOverview", "pin deals", "pin catalog", "pin chat", "pin records"])
})

it("saves genuine route additions once and skips identical route/local updates while pending and settled", async () => {
  const save = deferred<void>()
  jest.mocked(saveShortcuts).mockReturnValue(save.promise)
  const { rerender } = render(view())
  await flush()
  route("/leads", "page=1"); rerender(view()); await flush()
  expect(saveShortcuts).not.toHaveBeenCalled()
  route("/campaigns"); rerender(view()); await flush()
  expect(saveShortcuts).toHaveBeenCalledTimes(1)
  const submitted = jest.mocked(saveShortcuts).mock.calls[0][2]
  expect(submitted[0]).toEqual({ id: "campaigns", pinned: false })
  jest.mocked(loadShortcutsFromLocalStorage).mockReturnValue(submitted)
  act(() => { window.dispatchEvent(new CustomEvent(SHORTCUTS_UPDATED_EVENT, { detail: { siteId: mockSiteId } })) })
  route("/campaigns", "page=2"); rerender(view()); await flush()
  expect(saveShortcuts).toHaveBeenCalledTimes(1)
  await act(async () => { save.resolve() })
  route("/campaigns", "page=3"); rerender(view()); await flush()
  expect(saveShortcuts).toHaveBeenCalledTimes(1)
})

it("keeps Organization Chart active across employee profiles even with a legacy shortcut", async () => {
  const legacy = { id: "custom--employee-employee-1", href: "/employee/employee-1", isCustom: true, pinned: false }
  jest.mocked(loadShortcuts).mockResolvedValue([{ id: "organizationChart", pinned: false }, legacy])
  route("/organization-chart")
  const { rerender } = render(view())
  await flush()

  for (const path of ["/organization-chart", "/employee/employee-1", "/employee/employee-2"]) {
    route(path); rerender(view()); await flush()
    expect(screen.getByRole("link", { current: "page" })).toHaveAttribute("href", "/organization-chart")
    expect(screen.queryByRole("button", { name: `pin ${legacy.id}` })).not.toBeInTheDocument()
  }
  expect(saveShortcuts).not.toHaveBeenCalled()
})

it("persists pin and removal changes but not identical pin actions", async () => {
  render(view()); await flush()
  fireEvent.click(screen.getByText("pin leads")); await flush()
  fireEvent.click(screen.getByText("pin leads")); await flush()
  expect(saveShortcuts).toHaveBeenCalledTimes(1)
  expect(saveShortcuts).toHaveBeenLastCalledWith("user-a", "site-a", expect.arrayContaining([{ id: "leads", pinned: true }]))
  fireEvent.click(screen.getByText("remove leads")); await flush()
  expect(saveShortcuts).toHaveBeenCalledTimes(2)
})

it("ignores stale loads and foreign events and establishes a fresh user/site baseline", async () => {
  const old = deferred<ShortcutRecord[]>()
  jest.mocked(loadShortcuts).mockReturnValue(old.promise)
  const { rerender } = render(view())
  mockSiteId = "site-b"; mockUserId = "user-b"
  jest.mocked(loadShortcuts).mockResolvedValue([{ id: "campaigns", pinned: false }])
  rerender(view()); await flush()
  await act(async () => { old.resolve(initial) })
  expect(screen.queryByText("pin leads")).not.toBeInTheDocument()
  act(() => { window.dispatchEvent(new CustomEvent(SHORTCUTS_UPDATED_EVENT, { detail: { siteId: "site-a" } })) })
  expect(loadShortcutsFromLocalStorage).not.toHaveBeenCalled()
  expect(saveShortcuts).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("pin campaigns")); await flush()
  expect(saveShortcuts).toHaveBeenLastCalledWith("user-b", "site-b", expect.any(Array))
})

it("reports a rejected save without treating it as confirmed persistence", async () => {
  const save = deferred<void>()
  jest.mocked(saveShortcuts).mockReturnValue(save.promise)
  const error = new TypeError("Failed to fetch")
  const log = jest.spyOn(console, "error").mockImplementation(() => {})
  try {
    render(view()); await flush()
    fireEvent.click(screen.getByText("pin leads")); await flush()
    await act(async () => { save.reject(error) })
    expect(log).toHaveBeenCalledWith("Failed to save shortcuts", error)
    jest.mocked(saveShortcuts).mockResolvedValue(undefined)
    fireEvent.click(screen.getByText("pin leads")); await flush()
    expect(saveShortcuts).toHaveBeenCalledTimes(2)
  } finally { log.mockRestore() }
})