import { act, fireEvent, render, screen } from "@testing-library/react"
import { ReservationCustomerSelect } from "@/app/reservations/components/reservation-customer-select"
import { searchReservationCustomers } from "@/app/reservations/customer-search-actions"

jest.mock("@/app/reservations/customer-search-actions", () => ({ searchReservationCustomers: jest.fn() }))
jest.mock("@/app/pos/components/PosLeadDetailsDialog", () => ({ PosLeadDetailsDialog: () => null }))
jest.mock("@/app/pos/hooks/use-pos-customer-search", () => ({
  usePosCustomerSearch: () => { throw new Error("Reservations must not use POS search") },
}))

const search = jest.mocked(searchReservationCustomers)
const contact = { id: "contact", site_id: "site", name: "Jordan Reyes", email: "jordan@example.com" }
const props = { siteId: "site", t: (key: string) => key, leadValue: null, clearable: true }
const tick = (ms = 300) => act(async () => { jest.advanceTimersByTime(ms) })
const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } })

beforeEach(() => {
  jest.useFakeTimers()
  search.mockReset().mockResolvedValue({ leads: [] })
})
afterEach(() => { jest.useRealTimers() })

it.each(["Jordan Reyes", "jordan@example.com"])("selects an existing lead outside the initial list using %s", async (query) => {
  const select = jest.fn()
  search.mockImplementation(async (_site, term) => ({ leads: term ? [contact] : [] }))
  render(<ReservationCustomerSelect {...props} setLeadValue={select} />)
  await tick(0)
  type(query)
  expect(screen.getByRole("status")).toHaveTextContent("Searching customers")
  expect(screen.queryByText(`Use "${query}"`)).not.toBeInTheDocument()
  await tick()

  expect(search.mock.calls).toEqual([["site", ""], ["site", query]])
  expect(screen.queryByText(`Use "${query}"`)).not.toBeInTheDocument()
  fireEvent.click(screen.getByText("Jordan Reyes · jordan@example.com"))
  expect(select).toHaveBeenCalledWith({ mode: "existing", id: contact.id, label: "Jordan Reyes · jordan@example.com" })
})

it("offers creation only after a successful search with no matches", async () => {
  const select = jest.fn()
  search.mockImplementation(async (_site, term) => ({ leads: [], error: term === "Network failure" ? true : undefined }))
  render(<ReservationCustomerSelect {...props} setLeadValue={select} />)
  type("Network failure")
  await tick()
  expect(screen.getByRole("status")).toHaveTextContent("Customer search is unavailable")
  expect(screen.queryByText('Use "Network failure"')).not.toBeInTheDocument()

  type("New customer")
  expect(screen.queryByText('Use "New customer"')).not.toBeInTheDocument()
  await tick()
  fireEvent.click(screen.getByText('Use "New customer"'))
  expect(select).toHaveBeenCalledWith({ mode: "create", label: "New customer" })
})

it("discards a late result for a previous query", async () => {
  let resolve!: (value: { leads: typeof contact[] }) => void
  search.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  render(<ReservationCustomerSelect {...props} setLeadValue={jest.fn()} />)
  type("Jordan")
  await tick()
  type("Other customer")
  await tick()
  await act(async () => resolve({ leads: [contact] }))
  expect(screen.queryByText("Jordan Reyes · jordan@example.com")).not.toBeInTheDocument()
  expect(screen.getByText('Use "Other customer"')).toBeInTheDocument()
})