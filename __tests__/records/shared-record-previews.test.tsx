import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import SharedRecordsPage from "@/app/records/shared/page"
import { readSharedPreviews, type RecordPreview } from "@/app/records/lib/record-member-access"
import { readSharedCategoryPreviews } from "@/app/records/lib/category-previews"

const site = "00000000-0000-4000-8000-000000000010"
const preview = { record_id: "document-1", title: "A shared title", body: "Private to this session" }
const mockScope = { siteId: site, actor: "actor-a", read: { status: "ready", role: "marketing", locationRestricted: false, blockedScreens: [] as string[] } }
jest.mock("@/app/context/WorkspaceAccessSnapshot", () => ({ useWorkspaceAccessSnapshot: () => mockScope }))
jest.mock("@/app/context/LocalizationContext", () => {
  const messages = jest.requireActual("@/app/context/locales/screens/record-access").recordAccessMessages("en")
  return { useLocalization: () => ({ t: (key: string) => messages[key] }) }
})
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ currentSite: { id: site }, isLoading: false }) }))
jest.mock("@/app/records/lib/record-member-access", () => ({ readSharedPreviews: jest.fn() }))
jest.mock("@/app/records/lib/category-previews", () => ({ readSharedCategoryPreviews: jest.fn() }))
const read = jest.mocked(readSharedPreviews)
const readCategories = jest.mocked(readSharedCategoryPreviews)
function delayed() {
  let resolve!: (value: RecordPreview[]) => void
  const request = new Promise<RecordPreview[]>(r => { resolve = r })
  return { request, resolve }
}
beforeEach(() => { read.mockReset(); readCategories.mockReset(); mockScope.actor = "actor-a"; mockScope.read.blockedScreens = []; mockScope.siteId = site })
afterEach(() => { cleanup(); jest.useRealTimers() })

it("opens category previews on demand without editor links, and clears them after revocation", async () => {
  read.mockResolvedValue([preview])
  readCategories.mockResolvedValueOnce([{ category_id: "root", title: "Sales", body: "Sales guidelines" },
    { category_id: "child", title: "Calls", body: null }]).mockResolvedValue([])
  render(<SharedRecordsPage />)
  expect(await screen.findByText(preview.body)).toBeVisible()
  expect(readCategories).not.toHaveBeenCalled()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Categories" }), { button: 0 })
  expect(await screen.findByText("Sales guidelines")).toBeVisible()
  expect(screen.getByRole("heading", { name: "Calls" })).toBeVisible()
  expect(screen.queryByText(preview.body)).not.toBeInTheDocument()
  expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/records"])
  await act(async () => window.dispatchEvent(new Event("focus")))
  expect(await screen.findByText(/no shared previews/i)).toBeVisible()
  expect(screen.queryByText("Sales guidelines")).not.toBeInTheDocument()
  expect(read).toHaveBeenCalledTimes(1)
})

it("drops delivered content before a recheck, and treats denial/transport failure as unavailable, not cached", async () => {
  const fresh = delayed()
  read.mockResolvedValueOnce([preview]).mockReturnValueOnce(fresh.request).mockRejectedValueOnce(Error("denied"))
  render(<SharedRecordsPage />)
  expect(await screen.findByText(preview.body)).toBeVisible()
  expect(screen.getAllByRole("link").map(a => a.getAttribute("href"))).toEqual(["/records"])
  act(() => window.dispatchEvent(new Event("focus")))
  expect(screen.queryByText(preview.body)).not.toBeInTheDocument()
  await act(async () => fresh.resolve([]))
  expect(screen.getByText(/no shared previews/i)).toBeVisible()
  await act(async () => window.dispatchEvent(new Event("focus")))
  expect(screen.getByRole("button", { name: "Check again" })).toBeVisible()
  expect(screen.queryByText(preview.title)).not.toBeInTheDocument()
})

it("expires foreground display, aborts in-flight data on pagehide, and does not redisplay after logout, actor/site change or screen loss", async () => {
  jest.useFakeTimers()
  const late = delayed()
  read.mockResolvedValueOnce([preview]).mockReturnValueOnce(late.request).mockResolvedValue([])
  const ui = render(<SharedRecordsPage />)
  await act(async () => {})
  expect(screen.getByText(preview.body)).toBeVisible()
  act(() => jest.advanceTimersByTime(30_000))
  expect(screen.queryByText(preview.title)).not.toBeInTheDocument()
  act(() => window.dispatchEvent(new Event("pagehide")))
  expect(read.mock.calls[1][2].aborted).toBe(true)
  await act(async () => late.resolve([preview]))
  expect(screen.queryByText(preview.body)).not.toBeInTheDocument()

  const previousActor = delayed(); read.mockReturnValueOnce(previousActor.request)
  act(() => window.dispatchEvent(new Event("pageshow")))
  mockScope.actor = "actor-b"; ui.rerender(<SharedRecordsPage />)
  await act(async () => previousActor.resolve([preview]))
  expect(screen.queryByText(preview.body)).not.toBeInTheDocument()
  read.mockResolvedValue([preview]); await act(async () => window.dispatchEvent(new Event("focus")))
  expect(screen.getByText(preview.body)).toBeVisible()
  for (const dropped of [{ actor: "" }, { siteId: "different-site" }, { read: { ...mockScope.read, blockedScreens: ["records"] } }]) {
    Object.assign(mockScope, { actor: "actor-b", siteId: site, read: { ...mockScope.read, blockedScreens: [] } }, dropped)
    ui.rerender(<SharedRecordsPage />)
    expect(screen.queryByText(preview.body)).not.toBeInTheDocument()
  }
})

it("replaces pages instead of retaining an old preview while loading a new one", async () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ ...preview, record_id: `row-${i}`, body: `Text ${i}` }))
  read.mockResolvedValueOnce(rows).mockResolvedValueOnce([])
  render(<SharedRecordsPage />)
  fireEvent.click(await screen.findByRole("button", { name: "Next page" }))
  expect(read).toHaveBeenLastCalledWith(site, "row-19", expect.any(AbortSignal))
  expect(await screen.findByRole("button", { name: "First page" })).toBeVisible()
  expect(screen.queryByText("Text 0")).not.toBeInTheDocument()
})