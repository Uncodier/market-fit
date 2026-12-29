/** @jest-environment node */
import { listInventoryMovements } from "@/app/inventory/movements/actions"
import { createClient } from "@/lib/supabase/server"
import { userCanOnSite } from "@/lib/permissions/site-access"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/permissions/site-access", () => ({ userCanOnSite: jest.fn() }))
jest.mock("@/app/inventory/movements/operations", () => ({}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))

const site = "11111111-1111-4111-8111-111111111111"
const item = "22222222-2222-4222-8222-222222222222"
const query = () => ({ select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
  order: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue({ data: [] }) })

it("applies the exact item filter before limiting both sources", async () => {
  const movements = query(), events = query()
  const from = jest.fn().mockReturnValueOnce(movements).mockReturnValueOnce(events)
  jest.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) }, from })
  jest.mocked(userCanOnSite).mockResolvedValue(true)
  expect(await listInventoryMovements(site, item)).toEqual({ data: [] })
  expect(from.mock.calls).toEqual([["inventory_movements"], ["inventory_transfer_stock_events"]])
  for (const q of [movements, events]) {
    expect(q.eq.mock.calls).toEqual([["site_id", site], ["catalog_item_id", item]])
    expect(q.eq.mock.invocationCallOrder[1]).toBeLessThan(q.limit.mock.invocationCallOrder[0])
    expect(q.limit).toHaveBeenCalledWith(1000)
  }
})

it("rejects invalid item IDs instead of returning the unfiltered ledger", async () => {
  jest.clearAllMocks()
  expect((await listInventoryMovements(site, "wrong")).error).toBeTruthy()
  expect(createClient).not.toHaveBeenCalled()
})