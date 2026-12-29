/** @jest-environment node */
import { cloneCatalogItem } from "@/app/catalog/clone-action"
import { publicItemPath } from "@/app/catalog/public-item"
import { createClient } from "@/lib/supabase/server"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { getCurrentUserSiteRole } from "@/lib/auth/api-site-access"
import { marketplaceItem } from "../marketplace/catalog-fixture"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/auth/api-site-access", () => ({ getCurrentUserSiteRole: jest.fn() }))
jest.mock("@/lib/permissions/site-access", () => ({ userCanOnSite: jest.fn() }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))

const siteId = "11111111-1111-4111-8111-111111111111"
const itemId = "22222222-2222-4222-8222-222222222222"
const input = { siteId, itemId, name: "Coffee beans" }
const source = { ...marketplaceItem(itemId), site_id: siteId, is_marketplace_listed: true, sku: "OLD", parent_id: "parent",
  metadata: { hashtags: ["coffee"], variant_axes: [], option_values: { size: "M" }, contract_required: true } }
const client = {
  auth: { getUser: jest.fn() }, from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(), insert: jest.fn().mockReturnThis(), single: jest.fn(), maybeSingle: jest.fn(),
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createClient).mockResolvedValue(client)
  client.auth.getUser.mockResolvedValue({ data: { user: { id: "actor" } } })
  jest.mocked(getCurrentUserSiteRole).mockResolvedValue("collaborator")
  jest.mocked(userCanOnSite).mockResolvedValue(true)
})

it("clones a saved item without publishing or reusing its identity, stock or variant links", async () => {
  client.single.mockResolvedValueOnce({ data: source }).mockResolvedValueOnce({ data: { id: "copy" } })
  expect(await cloneCatalogItem(input)).toEqual({ id: "copy" })
  expect(client.eq).toHaveBeenCalledWith("site_id", siteId)
  expect(client.eq).toHaveBeenCalledWith("id", itemId)
  expect(client.insert).toHaveBeenCalledTimes(1)
  const row = client.insert.mock.calls[0][0]
  expect(row).toMatchObject({ site_id: siteId, name: input.name, target_sale_price: source.target_sale_price,
    is_pos_available: false, is_shop_listed: false, is_marketplace_listed: false, metadata: { hashtags: ["coffee"], contract_required: true } })
  for (const key of ["id", "sku", "parent_id", "quantity", "created_at"]) expect(row).not.toHaveProperty(key)
  expect(row.metadata).not.toHaveProperty("variant_axes")
  expect(row.metadata).not.toHaveProperty("option_values")
})

it("rejects untrusted pricing and denied creation before reading a source item", async () => {
  const forged = { ...input, target_sale_price: 0 }
  expect((await cloneCatalogItem(forged)).error).toBeTruthy()
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(userCanOnSite).mockImplementation(async (_, __, command) => command !== "insert")
  expect((await cloneCatalogItem(input)).error).toBeTruthy()
  expect(client.from).not.toHaveBeenCalled()
})

it("does not clone a different site's source or an inaccessible item", async () => {
  client.single.mockResolvedValueOnce({ data: { ...source, site_id: "other" } }).mockResolvedValueOnce({ data: null })
  expect((await cloneCatalogItem(input)).error).toBeTruthy()
  expect((await cloneCatalogItem(input)).error).toBeTruthy()
  expect(client.insert).not.toHaveBeenCalled()
})

it("offers variant URLs only for public, active same-site families", () => {
  const parent = { ...marketplaceItem("parent"), site_id: siteId, is_marketplace_listed: true }
  const child = { ...source, parent, is_marketplace_listed: false }
  expect(publicItemPath(child)).toBe(`/marketplace/${itemId}`)
  expect(publicItemPath({ ...child, status: "archived" })).toBeNull()
  expect(publicItemPath({ ...child, parent: { ...parent, site_id: "other" } })).toBeNull()
  expect(publicItemPath({ ...child, parent: { ...parent, availability_mode: "manual", availability_status: "sold_out" } })).toBeNull()
  expect(publicItemPath({ ...child, parent: { ...parent, is_marketplace_listed: false } })).toBeNull()
})