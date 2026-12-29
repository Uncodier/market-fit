/** @jest-environment node */
import { updateCatalogDetail } from "@/app/catalog/detail-actions"
import { requireRowEdit } from "@/lib/permissions/require-row-edit"
import { updateTag } from "next/cache"

jest.mock("@/lib/permissions/require-row-edit", () => ({ requireRowEdit: jest.fn() }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn(), updateTag: jest.fn() }))
jest.mock("@/app/marketplace/load-marketplace-home", () => ({ MARKETPLACE_CACHE_TAG: "marketplace-home" }))
jest.mock("@/app/shop/[siteSlug]/shop-catalog-shared", () => ({ shopCacheTag: () => "shop" }))
jest.mock("@/app/commerce/pdp-actions", () => ({ pdpCacheTag: () => "product" }))

const site = "11111111-1111-4111-8111-111111111111"
const id = "22222222-2222-4222-8222-222222222222"
const client = {
  from: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(), single: jest.fn(),
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(requireRowEdit).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof requireRowEdit>>)
  client.single.mockResolvedValue({ data: { id, updated_at: "now" } })
})

it("writes only the selected fields to the authorized catalog row, including cleared values", async () => {
  const result = await updateCatalogDetail(site, id, { sku: null })
  expect(requireRowEdit).toHaveBeenCalledWith(site, id)
  expect(client.from).toHaveBeenCalledWith("catalog_items")
  expect(client.update).toHaveBeenCalledWith({ sku: null, updated_at: expect.any(String) })
  expect(client.eq).toHaveBeenCalledWith("site_id", site)
  expect(client.eq).toHaveBeenCalledWith("id", id)
  expect(result.data).toEqual({ sku: null, updated_at: "now" })
})

it("saves Shop separately without publishing in Marketplace", async () => {
  const result = await updateCatalogDetail(site, id, { is_shop_listed: true })
  expect(result.data).toEqual({ is_shop_listed: true, updated_at: "now" })
  expect(client.update).toHaveBeenCalledWith({ is_shop_listed: true, updated_at: expect.any(String) })
  expect(updateTag).not.toHaveBeenCalledWith("marketplace-home")
})

it("writes only the publication flag and expires both storefronts and the item page", async () => {
  await updateCatalogDetail(site, id, { is_marketplace_listed: false })
  expect(client.update).toHaveBeenCalledWith({ is_marketplace_listed: false, updated_at: expect.any(String) })
  expect(updateTag).toHaveBeenCalledWith("marketplace-home")
  expect(updateTag).toHaveBeenCalledWith("shop")
  expect(updateTag).toHaveBeenCalledWith("product")
})

it("rejects invalid amounts, empty names and changes outside the detail editor", async () => {
  for (const patch of [{ target_sale_price: -1 }, { name: " " }, { name: "Name", status: "archived" }, { name: "Name", site_id: id }]) {
    expect((await updateCatalogDetail(site, id, patch)).error).toBeTruthy()
  }
  expect(client.update).not.toHaveBeenCalled()
})

it("rejects a missing or inaccessible category without changing the item", async () => {
  client.single.mockResolvedValueOnce({ data: null })
  expect((await updateCatalogDetail(site, id, { category_id: id })).error).toBeTruthy()
  expect(client.from).toHaveBeenCalledWith("catalog_categories")
  expect(client.eq).toHaveBeenCalledWith("site_id", site)
  expect(client.update).not.toHaveBeenCalled()
})

it("does not write if edit authorization fails", async () => {
  jest.mocked(requireRowEdit).mockRejectedValueOnce(new Error("Not authorized"))
  expect((await updateCatalogDetail(site, id, { name: "Coffee" })).error).toBeTruthy()
  expect(client.update).not.toHaveBeenCalled()
})