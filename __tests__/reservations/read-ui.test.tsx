import React from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import ReservationsPage from "@/app/reservations/page"
import useSWR from "swr"
import { getReservations } from "@/app/reservations/actions"
import { getCalendarBlocks } from "@/app/reservations/calendar-blocks-actions"
import { calendarReadWindow, listReadWindow, selectedListReadWindow } from "@/app/reservations/read-window"
import type { CalendarBlock, Reservation } from "@/app/types"

let mockParams = new URLSearchParams("date=2026-10-14&viewType=list")
let mockReadError: Error | undefined
let mockReservations: Pick<Reservation, "id" | "start_time" | "status" | "end_time">[] = []
let mockBlocks: Partial<CalendarBlock>[] = []
const mockReplace = jest.fn()
const mockMutate = jest.fn()
const mockFetchers: (() => Promise<unknown>)[] = []
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }), usePathname: () => "/reservations", useSearchParams: () => mockParams,
}))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({
  locale: "en",
  t: (key: string) => ({
    "reservations.view.list": "List view",
    "reservations.view.calendar": "Calendar view",
    "datePicker.selectDateRange": "Select date range",
    "datePicker.today": "Today",
    "commerce.pagination.next": "Next page",
    "commerce.pagination.previous": "Previous page",
  }[key] ?? ""),
}) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/reservations/actions", () => ({ getReservations: jest.fn() }))
jest.mock("@/app/reservations/calendar-blocks-actions", () => ({ getCalendarBlocks: jest.fn() }))
jest.mock("swr", () => ({ __esModule: true, default: jest.fn((key, fetcher) => {
  if (key?.[0] === "reservations" || key?.[0] === "calendar-blocks") mockFetchers.push(fetcher)
  return { data: { data: key?.[0] === "reservations" ? mockReservations : key?.[0] === "calendar-blocks" ? mockBlocks : [], members: [] }, error: key ? mockReadError : undefined, isLoading: false, mutate: mockMutate }
}) }))
jest.mock("@/app/reservations/components/CreateReservationDialog", () => ({ CreateReservationDialog: () => null }))
jest.mock("@/app/reservations/components/ReservationPaymentDialog", () => ({ ReservationPaymentDialog: () => null }))
jest.mock("@/app/reservations/components/CreateCalendarBlockDialog", () => ({ CreateCalendarBlockDialog: ({ open }: { open: boolean }) => open ? <div role="dialog">Create Calendar Block</div> : null }))
jest.mock("@/app/reservations/components/ReservationRowActions", () => ({ ReservationRowActions: () => null }))
jest.mock("@/app/reservations/attestation-actions", () => ({ getReservationAttestationSignedUrl: jest.fn() }))
jest.mock("@/app/reservations/components/ReservationCustomerCell", () => ({ ReservationCustomerCell: ({ reservation }: { reservation: Reservation }) => <span>{reservation.id}</span> }))
jest.mock("@/app/reservations/components/SchedulesList", () => ({ SchedulesList: () => <div>Schedules</div> }))
jest.mock("@/app/reservations/components/ReservationCalendar", () => ({ ReservationCalendar: () => <div>Calendar records</div> }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => <div data-testid="sticky-header">{children}</div> }))

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }))
  mockReadError = undefined; mockParams = new URLSearchParams("date=2026-10-14&viewType=list")
  mockReservations = []
  mockBlocks = []
  jest.clearAllMocks(); mockFetchers.length = 0
  ;(getReservations as jest.Mock).mockResolvedValue({ data: [] })
  ;(getCalendarBlocks as jest.Mock).mockResolvedValue({ data: [] })
})

it.each(["calendar", "service", "cancelled"])("places the %s list period control in the sticky header", (viewMode) => {
  mockParams.set("viewMode", viewMode)
  render(<ReservationsPage />)
  const picker = screen.getByRole("button", { name: "Select date range" })
  expect(picker.closest("footer")).toBeNull()
  expect(screen.getByTestId("sticky-header")).toContainElement(picker)
})

it.each(["calendar", "service", "cancelled"])("paginates %s rows in the footer and resets on filter change", (viewMode) => {
  mockParams.set("viewMode", viewMode)
  mockReservations = Array.from({ length: 51 }, (_, i) => ({
    id: `Booking ${i + 1}`,
    status: viewMode === "cancelled" ? "cancelled" : "pending",
    start_time: "2026-10-14T10:00:00Z",
    end_time: "2026-10-14T11:00:00Z",
  }))
  if (viewMode !== "cancelled") mockBlocks = [{
    id: "block", reason: "Maintenance", entity_type: "global",
    start_time: "2026-10-13T10:00:00Z", end_time: "2026-10-13T11:00:00Z",
  }]
  render(<ReservationsPage />)
  expect(screen.getByText("Booking 1")).toBeInTheDocument()
  expect(screen.queryByText("Booking 51")).not.toBeInTheDocument()
  const next = screen.getByRole("button", { name: "Next page" })
  const footer = next.closest("footer")!
  expect(footer).toHaveTextContent(`Showing 1–50 of ${51 + mockBlocks.length}`)
  fireEvent.click(next)
  expect(within(footer).getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page")
  expect(next).toBeDisabled()
  expect(screen.getByText("Booking 51")).toBeInTheDocument()
  expect(screen.queryByText("Booking 1")).not.toBeInTheDocument()
  if (viewMode !== "cancelled") expect(screen.getByText("Maintenance")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Select date range" }))
  fireEvent.click(screen.getByText("Today"))
  expect(within(footer).getByRole("button", { name: "1" })).toHaveAttribute("aria-current", "page")
})

it("reads the selected list period and keeps the calendar's URL navigation independent", async () => {
  const { rerender } = render(<ReservationsPage />)
  const listRange = listReadWindow(new Date(2026, 9, 14))
  expect((useSWR as jest.Mock).mock.calls[0][0]).toEqual(["reservations", "site", listRange.start, listRange.end])
  await mockFetchers[0](); await mockFetchers[1]()
  expect(getReservations).toHaveBeenCalledWith("site", listRange)
  expect(getCalendarBlocks).toHaveBeenCalledWith("site", listRange)
  fireEvent.click(screen.getByRole("button", { name: "Select date range" }))
  fireEvent.click(screen.getByText("Today"))
  const today = selectedListReadWindow(new Date(), new Date())
  await mockFetchers.at(-2)!(); await mockFetchers.at(-1)!()
  expect(getReservations).toHaveBeenLastCalledWith("site", today)
  expect(getCalendarBlocks).toHaveBeenLastCalledWith("site", today)
  fireEvent.click(screen.getByRole("button", { name: "Clear date range" }))
  expect((useSWR as jest.Mock).mock.calls.at(-3)?.[0]).toEqual(["reservations", "site", listRange.start, listRange.end])
  expect(mockReplace).not.toHaveBeenCalled()
  mockParams = new URLSearchParams("date=2026-11-14&viewType=calendar&calView=week")
  ;(useSWR as jest.Mock).mockClear()
  rerender(<ReservationsPage />)
  const range = calendarReadWindow(new Date(2026, 10, 14), "week")
  expect((useSWR as jest.Mock).mock.calls[0][0]).toEqual(["reservations", "site", range.start, range.end])
  expect(screen.queryByRole("button", { name: "Select date range" })).not.toBeInTheDocument()
})

it("renders retryable errors rather than an empty or partial calendar/list", async () => {
  mockReadError = new Error("Calendar data could not be loaded.")
  render(<ReservationsPage />)
  expect(screen.getByRole("alert")).toHaveTextContent("Calendar data could not be loaded.")
  expect(screen.queryByText("No reservations found")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(mockMutate).toHaveBeenCalledTimes(2)
  ;(getReservations as jest.Mock).mockResolvedValue({ data: [], error: "Subread failed" })
  await expect(mockFetchers[0]()).rejects.toThrow("Subread failed")
})

it("does not read reservations or blocks for schedule-only view", () => {
  mockParams = new URLSearchParams("viewMode=schedules")
  render(<ReservationsPage />)
  expect((useSWR as jest.Mock).mock.calls.slice(0, 2).map(call => call[0])).toEqual([null, null])
  expect(screen.queryByRole("button", { name: "Select date range" })).not.toBeInTheDocument()
})

it("opens Block Time from the tools zone without changing the selected tab", () => {
  render(<ReservationsPage />)
  const blockTime = screen.getByRole("button", { name: "Block Time" })
  expect(blockTime.closest("[data-toolbar-zone]")).toHaveAttribute("data-toolbar-zone", "tools")
  fireEvent.click(blockTime)
  expect(screen.getByRole("dialog")).toHaveTextContent("Create Calendar Block")
  expect(screen.getByRole("tab", { name: "By Date" })).toHaveAttribute("aria-selected", "true")
  expect(mockReplace).not.toHaveBeenCalled()
})

it("keeps Block Time outside the mobile drawer and Cancelled in its view selector", () => {
  ;(window.matchMedia as jest.Mock).mockReturnValue({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() })
  render(<ReservationsPage />)
  expect(screen.getByRole("button", { name: "Block Time" })).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Search" }))
  const drawer = screen.getByRole("dialog", { name: "Search" })
  const tabs = within(drawer).getByRole("tablist")
  expect(within(tabs).getByRole("tab", { name: "Cancelled" })).toBeInTheDocument()
  expect(within(drawer).queryByRole("button", { name: "Block Time" })).not.toBeInTheDocument()
  expect(within(drawer).getByText("Date Range")).toBeInTheDocument()
  const calendar = within(drawer).getByRole("button", { name: "Select date range" })
  expect(calendar).toHaveAttribute("aria-description", expect.stringMatching(/Oct 1.*Oct 31, 2026/))
  expect(calendar).toHaveAttribute("data-date-range-trigger")
})

it("uses one selector and isolates cancelled reservations while preserving the regular calendar preference", () => {
  mockParams.set("viewType", "calendar")
  mockReservations = [
    { id: "Pending booking", status: "pending", start_time: "2026-10-14T10:00:00Z", end_time: "2026-10-14T11:00:00Z" },
    { id: "Cancelled booking", status: "cancelled", start_time: "2026-10-14T11:00:00Z", end_time: "2026-10-14T12:00:00Z" },
  ]
  const { rerender } = render(<ReservationsPage />)
  const tabs = screen.getByRole("tablist")
  expect(within(tabs).getAllByRole("tab").map(tab => tab.textContent)).toEqual(["By Date", "By Service", "Schedules", "Cancelled"])
  expect(screen.getByRole("button", { name: "Calendar view" })).toBeInTheDocument()

  fireEvent.mouseDown(within(tabs).getByRole("tab", { name: "Cancelled" }), { button: 0 })
  expect(mockReplace).toHaveBeenLastCalledWith("/reservations?date=2026-10-14&viewType=calendar&viewMode=cancelled", { scroll: false })
  mockParams.set("viewMode", "cancelled")
  ;(useSWR as jest.Mock).mockClear()
  rerender(<ReservationsPage />)
  expect(screen.getByRole("tab", { name: "Cancelled" })).toHaveAttribute("aria-selected", "true")
  expect(screen.getByText("Cancelled booking")).toBeInTheDocument()
  expect(screen.queryByText("Pending booking")).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Calendar view" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Select date range" })).toBeInTheDocument()
  const range = listReadWindow(new Date(2026, 9, 14))
  expect((useSWR as jest.Mock).mock.calls.slice(0, 2).map(call => call[0])).toEqual([
    ["reservations", "site", range.start, range.end], null,
  ])

  fireEvent.mouseDown(screen.getByRole("tab", { name: "By Date" }), { button: 0 })
  expect(mockReplace).toHaveBeenLastCalledWith("/reservations?date=2026-10-14&viewType=calendar&viewMode=calendar", { scroll: false })
  mockParams.set("viewMode", "calendar")
  rerender(<ReservationsPage />)
  expect(screen.getByText("Calendar records")).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole("button", { name: "Calendar view" }), { key: "ArrowDown" })
  expect(screen.getByRole("button", { name: "Calendar view" })).toHaveAttribute("aria-pressed", "true")
  fireEvent.click(screen.getByRole("button", { name: "List view" }))
  expect(mockReplace).toHaveBeenLastCalledWith("/reservations?date=2026-10-14&viewType=list&viewMode=calendar", { scroll: false })
  mockParams.set("viewType", "list")
  rerender(<ReservationsPage />)
  expect(screen.getByRole("button", { name: "List view" })).toBeVisible()
  expect(screen.getByText("Pending booking")).toBeInTheDocument()
  expect(screen.queryByText("Cancelled booking")).not.toBeInTheDocument()
})