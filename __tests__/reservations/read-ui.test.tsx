import React from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { ReservationListPeriod } from "@/app/reservations/components/ReservationListPeriod"
import ReservationsPage from "@/app/reservations/page"
import useSWR from "swr"
import { getReservations } from "@/app/reservations/actions"
import { getCalendarBlocks } from "@/app/reservations/calendar-blocks-actions"
import { calendarReadWindow, listReadWindow } from "@/app/reservations/read-window"
import { ReservationsEmpty, ReservationsTableFrame } from "@/app/reservations/components/reservation-table"
import type { Reservation } from "@/app/types"

let mockParams = new URLSearchParams("date=2026-10-14&viewType=list")
let mockReadError: Error | undefined
let mockReservations: Pick<Reservation, "id" | "start_time" | "status">[] = []
const mockReplace = jest.fn()
const mockMutate = jest.fn()
const mockFetchers: (() => Promise<unknown>)[] = []
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }), usePathname: () => "/reservations", useSearchParams: () => mockParams,
}))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({
  t: (key: string) => key === "reservations.view.calendar" ? "Calendar view" : "",
}) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/reservations/actions", () => ({ getReservations: jest.fn() }))
jest.mock("@/app/reservations/calendar-blocks-actions", () => ({ getCalendarBlocks: jest.fn() }))
jest.mock("swr", () => ({ __esModule: true, default: jest.fn((key, fetcher) => {
  if (key?.[0] === "reservations" || key?.[0] === "calendar-blocks") mockFetchers.push(fetcher)
  return { data: { data: key?.[0] === "reservations" ? mockReservations : [], members: [] }, error: key ? mockReadError : undefined, isLoading: false, mutate: mockMutate }
}) }))
jest.mock("@/app/reservations/components/CreateReservationDialog", () => ({ CreateReservationDialog: () => null }))
jest.mock("@/app/reservations/components/ReservationPaymentDialog", () => ({ ReservationPaymentDialog: () => null }))
jest.mock("@/app/reservations/components/CreateCalendarBlockDialog", () => ({ CreateCalendarBlockDialog: ({ open }: { open: boolean }) => open ? <div role="dialog">Create Calendar Block</div> : null }))
jest.mock("@/app/reservations/components/ReservationRowActions", () => ({ ReservationRowActions: () => null }))
jest.mock("@/app/reservations/attestation-actions", () => ({ getReservationAttestationSignedUrl: jest.fn() }))
jest.mock("@/app/reservations/components/ReservationsList", () => ({ ReservationsList: ({ footer }: { footer: React.ReactNode }) => <div>Service records<footer>{footer}</footer></div> }))
jest.mock("@/app/reservations/components/ReservationsByDateList", () => ({ ReservationsByDateList: ({ footer, reservations }: { footer: React.ReactNode; reservations: Reservation[] }) => <div>Date records{reservations.map(({ id }) => <div key={id}>{id}</div>)}<footer>{footer}</footer></div> }))
jest.mock("@/app/reservations/components/SchedulesList", () => ({ SchedulesList: () => <div>Schedules</div> }))
jest.mock("@/app/reservations/components/ReservationCalendar", () => ({ ReservationCalendar: () => <div>Calendar records</div> }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => <div data-testid="sticky-header">{children}</div> }))

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }))
  mockReadError = undefined; mockParams = new URLSearchParams("date=2026-10-14&viewType=list")
  mockReservations = []
  jest.clearAllMocks(); mockFetchers.length = 0
  ;(getReservations as jest.Mock).mockResolvedValue({ data: [] })
  ;(getCalendarBlocks as jest.Mock).mockResolvedValue({ data: [] })
})

it("provides month picker and navigation without the explanatory note", () => {
  const change = jest.fn()
  render(<ReservationListPeriod date={new Date(2026, 0, 31)} onChange={change} />)
  expect(screen.queryByText(/Showing all reservations and blocks/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Next month" }))
  expect(change).toHaveBeenLastCalledWith(new Date(2026, 1, 28))
  fireEvent.change(screen.getByLabelText("Reservation month"), { target: { value: "2027-12" } })
  expect(change).toHaveBeenLastCalledWith(new Date(2027, 11, 1))
})

it.each(["calendar", "service"])("places the %s list month controls in the footer, outside the sticky header", (viewMode) => {
  mockParams.set("viewMode", viewMode)
  render(<ReservationsPage />)
  expect(screen.getByLabelText("Reservation month").closest("footer")).not.toBeNull()
  expect(screen.getByTestId("sticky-header")).not.toContainElement(screen.getByLabelText("Reservation month"))
})

it.each([false, true])("keeps month navigation in the shared table footer (empty: %s)", (empty) => {
  const footer = <ReservationListPeriod date={new Date(2026, 9, 14)} onChange={jest.fn()} />
  render(empty ? <ReservationsEmpty footer={footer} /> : <ReservationsTableFrame count={2} footer={footer}><tr><td>Record</td></tr></ReservationsTableFrame>)
  const tableFooter = screen.getByLabelText("Reservation month").closest("footer")
  expect(tableFooter).toHaveClass("border-t", "border-border/60", "px-4", "py-3")
  expect(screen.getByRole("button", { name: "Next month" })).toBeEnabled()
})

it("keys and fetches list month, changes URL with picker, then matches calendar navigation", async () => {
  const { rerender } = render(<ReservationsPage />)
  const listRange = listReadWindow(new Date(2026, 9, 14))
  expect((useSWR as jest.Mock).mock.calls[0][0]).toEqual(["reservations", "site", listRange.start, listRange.end])
  await mockFetchers[0](); await mockFetchers[1]()
  expect(getReservations).toHaveBeenCalledWith("site", listRange)
  expect(getCalendarBlocks).toHaveBeenCalledWith("site", listRange)
  fireEvent.click(screen.getByRole("button", { name: "Next month" }))
  expect(mockReplace).toHaveBeenCalledWith("/reservations?date=2026-11-14&viewType=list", { scroll: false })
  mockParams = new URLSearchParams("date=2026-11-14&viewType=calendar&calView=week")
  ;(useSWR as jest.Mock).mockClear()
  rerender(<ReservationsPage />)
  const range = calendarReadWindow(new Date(2026, 10, 14), "week")
  expect((useSWR as jest.Mock).mock.calls[0][0]).toEqual(["reservations", "site", range.start, range.end])
  expect(screen.queryByLabelText("Reservation month")).not.toBeInTheDocument()
})

it("renders retryable errors rather than an empty or partial calendar/list", async () => {
  mockReadError = new Error("Calendar data could not be loaded.")
  render(<ReservationsPage />)
  expect(screen.getByRole("alert")).toHaveTextContent("Calendar data could not be loaded.")
  expect(screen.queryByText("Date records")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(mockMutate).toHaveBeenCalledTimes(2)
  ;(getReservations as jest.Mock).mockResolvedValue({ data: [], error: "Subread failed" })
  await expect(mockFetchers[0]()).rejects.toThrow("Subread failed")
})

it("does not read reservations or blocks for schedule-only view", () => {
  mockParams = new URLSearchParams("viewMode=schedules")
  render(<ReservationsPage />)
  expect((useSWR as jest.Mock).mock.calls.slice(0, 2).map(call => call[0])).toEqual([null, null])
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
})

it("uses one selector and isolates cancelled reservations while preserving the regular calendar preference", () => {
  mockParams.set("viewType", "calendar")
  mockReservations = [
    { id: "Pending booking", status: "pending", start_time: "2026-10-14T10:00:00Z" },
    { id: "Cancelled booking", status: "cancelled", start_time: "2026-10-14T11:00:00Z" },
  ]
  const { rerender } = render(<ReservationsPage />)
  const tabs = screen.getByRole("tablist")
  expect(within(tabs).getAllByRole("tab").map(tab => tab.textContent)).toEqual(["By Date", "By Service", "Schedules", "Cancelled"])
  expect(screen.getByRole("radio", { name: "Calendar view" })).toBeInTheDocument()

  fireEvent.mouseDown(within(tabs).getByRole("tab", { name: "Cancelled" }), { button: 0 })
  expect(mockReplace).toHaveBeenLastCalledWith("/reservations?date=2026-10-14&viewType=calendar&viewMode=cancelled", { scroll: false })
  mockParams.set("viewMode", "cancelled")
  ;(useSWR as jest.Mock).mockClear()
  rerender(<ReservationsPage />)
  expect(screen.getByRole("tab", { name: "Cancelled" })).toHaveAttribute("aria-selected", "true")
  expect(screen.getByText("Cancelled booking")).toBeInTheDocument()
  expect(screen.queryByText("Pending booking")).not.toBeInTheDocument()
  expect(screen.queryByRole("radio", { name: "Calendar view" })).not.toBeInTheDocument()
  expect(screen.getByLabelText("Reservation month")).toBeInTheDocument()
  const range = listReadWindow(new Date(2026, 9, 14))
  expect((useSWR as jest.Mock).mock.calls.slice(0, 2).map(call => call[0])).toEqual([
    ["reservations", "site", range.start, range.end], null,
  ])

  fireEvent.mouseDown(screen.getByRole("tab", { name: "By Date" }), { button: 0 })
  expect(mockReplace).toHaveBeenLastCalledWith("/reservations?date=2026-10-14&viewType=calendar&viewMode=calendar", { scroll: false })
  mockParams.set("viewMode", "calendar")
  rerender(<ReservationsPage />)
  expect(screen.getByText("Calendar records")).toBeInTheDocument()
  mockParams.set("viewType", "list")
  rerender(<ReservationsPage />)
  expect(screen.getByText("Pending booking")).toBeInTheDocument()
  expect(screen.queryByText("Cancelled booking")).not.toBeInTheDocument()
})