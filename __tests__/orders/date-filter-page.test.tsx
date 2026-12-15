import type { ReactNode } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { endOfDay, startOfDay } from "date-fns"
import { SWRConfig } from "swr"
import { toast } from "sonner"
import OrdersPage from "@/app/orders/page"
import { listOrders, updateOrderStatus } from "@/app/orders/actions"
import { listLocations } from "@/app/inventory/actions"
import { useOrdersRealtime } from "@/app/orders/hooks/useOrdersRealtime"
import { cacheOrdersDateRange, ordersDateRangeStorageKey } from "@/app/orders/date-range-cache"
import type { DateRangePickerProps } from "@/app/components/ui/date-range-picker"

let mockSiteId = "site-1"
let mockIsSiteLoading = false
let mockViewType = "table"
let mockCanUpdate = false
jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => ({ currentSite: { id: mockSiteId }, isLoading: mockIsSiteLoading }),
}))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key, locale: "en" }) }))
jest.mock("@/app/context/PermissionContext", () => ({
  usePermissions: () => ({ can: () => mockCanUpdate }), useOptionalPermissions: () => null,
}))
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }))
jest.mock("@/app/orders/actions", () => ({ listOrders: jest.fn(), updateOrderStatus: jest.fn() }))
jest.mock("@/app/inventory/actions", () => ({ listLocations: jest.fn(async () => ({ data: [] })) }))
jest.mock("@/app/orders/hooks/useOrdersRealtime", () => ({ useOrdersRealtime: jest.fn() }))
jest.mock("@/lib/printer/hooks/use-printer-realtime", () => ({ usePrinterRealtime: jest.fn() }))
jest.mock("@/lib/printer/hooks/use-printer", () => ({ usePrinterSettings: () => ({}) }))
jest.mock("@/lib/printer", () => ({ ticketBrandFromSite: () => ({}) }))
jest.mock("@/app/orders/hooks/use-order-printing", () => ({ useOrderPrinting: () => ({ printingKey: null, printOrder: jest.fn() }) }))
jest.mock("@/app/hooks/use-mobile-view", () => ({ useMobileView: () => [mockViewType, jest.fn()] }))
jest.mock("use-debounce", () => ({ useDebounce: (value: unknown) => [value] }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
jest.mock("@/app/components/ui/mobile-filters-drawer", () => ({
  MobileFiltersDrawer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  FilterContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  FilterSection: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
jest.mock("@/app/components/ui/search-input", () => ({ SearchInput: () => null }))
jest.mock("@/app/components/ui/sort-dropdown", () => ({ SortDropdown: () => null }))
jest.mock("@/app/components/view-selector", () => ({ ViewSelector: () => null }))
jest.mock("@/app/components/printer/PrinterSyncBadge", () => ({ PrinterSyncBadge: () => null }))
jest.mock("@/app/components/ui/confirm-dialog", () => ({ ConfirmDialog: () => null }))
jest.mock("@/app/orders/components/OrdersKanban", () => ({
  ...jest.requireActual("@/app/orders/components/OrdersKanban"),
  OrdersKanbanSkeleton: () => <div role="status">Loading orders</div>,
}))
// Exercise the real board and page callback; substitute the drop gesture for jsdom layout.
jest.mock("@hello-pangea/dnd", () => ({
  DragDropContext: ({ children, onDragEnd }: { children: ReactNode; onDragEnd: (result: unknown) => void }) => (
    <div>{children}{["pending", "completed"].map(status => <button key={status} onClick={() => onDragEnd({
      draggableId: "order-1", source: { droppableId: "pending", index: 0 }, destination: { droppableId: status, index: 1 },
    })}>Drop in {status}</button>)}</div>
  ),
  Droppable: ({ droppableId, children }: { droppableId: string; children: (provided: object, snapshot: object) => ReactNode }) =>
    children({ droppableProps: { "data-testid": `column-${droppableId}` } }, {}),
  Draggable: ({ children }: { children: (provided: object, snapshot: object) => ReactNode }) => children({}, {}),
}))
jest.mock("@/app/orders/components/OrdersTable", () => ({
  OrdersTableSkeleton: () => <div role="status">Loading orders</div>,
  OrdersTable: ({ page, onPageChange }: { page: number; onPageChange: (page: number) => void }) => (
    <button onClick={() => onPageChange(page + 1)}>Page {page}</button>
  ),
}))
jest.mock("@/app/components/ui/date-range-picker", () => ({
  CalendarDateRangePicker: ({ onRangeChange, rangePreset, disabled }: DateRangePickerProps) => (
    <div>
      <span data-testid="preset">{rangePreset ?? "none"}</span>
      <button disabled={disabled} onClick={() => onRangeChange?.(startOfDay(new Date()), endOfDay(new Date()), "today")}>Today</button>
      <button disabled={disabled} onClick={() => onRangeChange?.(startOfDay(new Date()), endOfDay(new Date()), "custom")}>Custom</button>
    </div>
  ),
}))

const mockListOrders = jest.mocked(listOrders)
const storageKey = ordersDateRangeStorageKey("site-1")
const order = {
  id: "order-1", site_id: "site-1", sale_id: "sale", order_number: "ORD-1", status: "pending",
  items: [], subtotal: 20, tax_total: 0, discount_total: 0, total: 20,
  created_at: "2026-09-30T12:00:00Z", updated_at: "2026-09-30T12:00:00Z",
}

function renderPage() {
  const config = { provider: () => new Map(), dedupingInterval: 0, revalidateOnFocus: false }
  const tree = () => <SWRConfig value={config}><OrdersPage /></SWRConfig>
  const view = render(tree())
  return { ...view, rerenderPage: () => view.rerender(tree()) }
}

describe("Orders page", () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date(2026, 8, 30, 23, 59, 59))
    window.localStorage.clear()
    mockSiteId = "site-1"
    mockIsSiteLoading = false
    mockViewType = "table"
    mockCanUpdate = false
    jest.mocked(updateOrderStatus).mockReset()
    jest.mocked(toast.error).mockClear()
    jest.mocked(listLocations).mockClear()
    jest.mocked(useOrdersRealtime).mockClear()
    mockListOrders.mockReset()
    mockListOrders.mockResolvedValue({ data: [], count: 100, error: null })
  })
  afterEach(() => jest.useRealTimers())

  it.each(["table", "kanban"])("waits for site initialization before requesting orders in %s view", async (viewType) => {
    mockViewType = viewType
    mockIsSiteLoading = true
    mockListOrders.mockImplementation(async () => mockIsSiteLoading
      ? { data: [], count: 0, error: "Forbidden" }
      : { data: [order], count: 1, error: null })
    const { rerenderPage } = renderPage()
    await act(async () => { jest.advanceTimersByTime(1000) })

    expect(mockListOrders).not.toHaveBeenCalled()
    expect(listLocations).not.toHaveBeenCalled()
    expect(useOrdersRealtime).toHaveBeenLastCalledWith(undefined, expect.any(Function))
    expect(screen.getByRole("status")).toHaveTextContent("Loading orders")
    expect(screen.queryByText(/Failed to load orders/)).not.toBeInTheDocument()

    mockIsSiteLoading = false
    rerenderPage()
    await waitFor(() => expect(mockListOrders).toHaveBeenCalledTimes(1))
    expect(listLocations).toHaveBeenCalledWith("site-1")
    expect(useOrdersRealtime).toHaveBeenLastCalledWith("site-1", expect.any(Function))
    expect(screen.queryByText(/Failed to load orders/)).not.toBeInTheDocument()
    expect(await screen.findByText(viewType === "table" ? "Page 1" : "ORD-1")).toBeInTheDocument()
  })

  it("moves the card on drop and restores its column with the save error only on rejection", async () => {
    mockViewType = "kanban"
    mockCanUpdate = true
    mockListOrders.mockResolvedValue({ data: [order], count: 1 })
    let reject!: (error: Error) => void
    jest.mocked(updateOrderStatus).mockReturnValue(new Promise((_, fail) => { reject = fail }))
    renderPage()
    expect(await screen.findByTestId("column-pending")).toHaveTextContent("ORD-1")
    fireEvent.click(screen.getByRole("button", { name: "Drop in pending" }))
    expect(updateOrderStatus).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Drop in completed" }))
    expect(screen.getByTestId("column-completed")).toHaveTextContent("ORD-1")
    expect(screen.getByTestId("column-pending")).not.toHaveTextContent("ORD-1")
    expect(toast.error).not.toHaveBeenCalled()
    await act(async () => { reject(new Error("Connection lost")) })
    expect(screen.getByTestId("column-pending")).toHaveTextContent("ORD-1")
    expect(screen.getByTestId("column-completed")).not.toHaveTextContent("ORD-1")
    expect(toast.error).toHaveBeenCalledWith("Connection lost")
  })

  it.each(["Forbidden", "Not authenticated"])("shows %s without repeatedly retrying it", async (error) => {
    jest.setSystemTime(new Date(2026, 8, 30, 12))
    mockListOrders.mockResolvedValue({ data: [], count: 0, error })
    renderPage()
    expect(await screen.findByText(`Failed to load orders. ${error}`)).toBeInTheDocument()
    await act(async () => { jest.advanceTimersByTime(30000) })
    expect(mockListOrders).toHaveBeenCalledTimes(1)
  })

  it("requests today's bounds on reload, updates the desktop picker, and resets pagination at midnight", async () => {
    cacheOrdersDateRange("site-1", {
      startDate: new Date(2026, 8, 29), endDate: endOfDay(new Date(2026, 8, 29)), preset: "today",
    })
    renderPage()
    await waitFor(() => expect(mockListOrders).toHaveBeenCalled())
    expect(mockListOrders.mock.calls[0][0]).toMatchObject({
      startDate: startOfDay(new Date()).toISOString(), endDate: endOfDay(new Date()).toISOString(), page: 1,
    })
    expect(screen.getAllByTestId("preset").map((element) => element.textContent)).toEqual(["today"])
    fireEvent.click(await screen.findByRole("button", { name: "Page 1" }))
    await waitFor(() => expect(mockListOrders.mock.calls.at(-1)?.[0].page).toBe(2))
    mockListOrders.mockClear()
    await act(async () => { jest.advanceTimersByTime(1000) })
    await waitFor(() => expect(mockListOrders).toHaveBeenCalled())
    for (const [params] of mockListOrders.mock.calls) {
      expect(params).toMatchObject({
        startDate: new Date(2026, 9, 1).toISOString(), endDate: endOfDay(new Date(2026, 9, 1)).toISOString(), page: 1,
      })
    }
  })

  it("persists preset changes and clears the entire selection", async () => {
    renderPage()
    fireEvent.click(screen.getAllByRole("button", { name: "Today" })[0])
    expect(JSON.parse(window.localStorage.getItem(storageKey)!)).toMatchObject({ preset: "today" })
    fireEvent.click(screen.getByRole("button", { name: "Custom" }))
    const saved = JSON.parse(window.localStorage.getItem(storageKey)!)
    expect(saved.preset).toBe("custom")
    await act(async () => { jest.advanceTimersByTime(1000) })
    expect(JSON.parse(window.localStorage.getItem(storageKey)!)).toEqual(saved)
    fireEvent.click(screen.getAllByRole("button", { name: "Clear date range" })[0])
    expect(window.localStorage.getItem(storageKey)).toBe("null")
    expect(screen.getAllByTestId("preset").map((element) => element.textContent)).toEqual(["none"])
    await waitFor(() => expect(mockListOrders.mock.calls.at(-1)?.[0]).toMatchObject({
      startDate: undefined, endDate: undefined,
    }))
  })

  it("resets pagination when switching away and back without changing the dates", async () => {
    const { rerenderPage } = renderPage()
    fireEvent.click(await screen.findByRole("button", { name: "Page 1" }))
    await screen.findByRole("button", { name: "Page 2" })
    mockSiteId = "site-2"
    rerenderPage()
    await screen.findByRole("button", { name: "Page 1" })
    mockSiteId = "site-1"
    rerenderPage()
    await screen.findByRole("button", { name: "Page 1" })
    expect(screen.queryByRole("button", { name: "Page 2" })).not.toBeInTheDocument()
  })
})