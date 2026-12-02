/** @jest-environment node */

import { searchReservationCustomers } from "@/app/reservations/customer-search-actions"
import { reservationReadClient } from "@/app/reservations/read-access"

jest.mock("@/app/reservations/read-access", () => ({ reservationReadClient: jest.fn() }))

const site = "12345678-1234-4234-8234-123456789012"
const readClient = jest.mocked(reservationReadClient)

beforeEach(() => { readClient.mockReset() })

function mockQuery(result: { data: unknown; error: unknown }) {
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), or: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), abortSignal: jest.fn().mockResolvedValue(result),
  }
  const from = jest.fn().mockReturnValue(query)
  readClient.mockResolvedValue({ from })
  return { query, from }
}

it("searches a bounded set of leads under the authorized site's session", async () => {
  const lead = { id: "contact", site_id: site, name: "Test Customer" }
  const { query, from } = mockQuery({ data: [lead], error: null })
  await expect(searchReservationCustomers(site, ' Test_% ')).resolves.toEqual({ leads: [lead] })
  expect(readClient).toHaveBeenCalledWith(site)
  expect(from).toHaveBeenCalledWith("leads")
  expect(query.eq).toHaveBeenCalledWith("site_id", site)
  const pattern = JSON.stringify("%Test\\_\\%%")
  expect(query.or).toHaveBeenCalledWith(["name", "email", "personal_email", "phone", "company->>name"]
    .map(field => `${field}.ilike.${pattern}`).join(","))
  expect(query.limit).toHaveBeenCalledWith(30)
})

it("uses an unfiltered, bounded list when opening the selector", async () => {
  const { query } = mockQuery({ data: [], error: null })
  await expect(searchReservationCustomers(site, "  ")).resolves.toEqual({ leads: [] })
  expect(query.or).not.toHaveBeenCalled()
  expect(query.limit).toHaveBeenCalledWith(30)
})

it("rejects invalid input and treats lack of access or database failures as errors, not empty searches", async () => {
  await expect(searchReservationCustomers("invalid", "Test")).resolves.toEqual({ leads: [], error: true })
  await expect(searchReservationCustomers(site, "X".repeat(201))).resolves.toEqual({ leads: [], error: true })
  expect(readClient).not.toHaveBeenCalled()
  readClient.mockRejectedValueOnce(new Error("Forbidden"))
  await expect(searchReservationCustomers(site, "Test")).resolves.toEqual({ leads: [], error: true })
  mockQuery({ data: null, error: { message: "Database unavailable" } })
  await expect(searchReservationCustomers(site, "Test")).resolves.toEqual({ leads: [], error: true })
})