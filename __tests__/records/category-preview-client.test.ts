import { readSharedCategoryPreviews } from "@/app/records/lib/category-previews"

const site = "00000000-0000-4000-8000-000000000010"
const category = "00000000-0000-4000-8000-000000000020"
const row = { category_id: category, title: "Sales guidelines", body: "Use the current price list." }
const mockRpc = jest.fn()
jest.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: mockRpc }) }))

it("reads only ordered category text previews for the requested site and cursor", async () => {
  const signal = new AbortController().signal
  const abortSignal = jest.fn().mockResolvedValue({ data: [row] })
  const order = jest.fn(() => ({ abortSignal }))
  mockRpc.mockReturnValue({ order })
  expect(await readSharedCategoryPreviews(site, null, signal)).toEqual([row])
  expect(mockRpc).toHaveBeenCalledWith("read_my_shared_categories", { p_site_id: site, p_after: null })
  expect(order).toHaveBeenCalledWith("category_id")
  expect(abortSignal).toHaveBeenCalledWith(signal)
  for (const rows of [[row, row], [{ ...row, private_notes: "extra" }], [{ ...row, title: {} }], Array(22).fill(row)]) {
    abortSignal.mockResolvedValueOnce({ data: rows })
    await expect(readSharedCategoryPreviews(site, null, signal)).rejects.toThrow(/unavailable/)
  }
  await expect(readSharedCategoryPreviews(site, category, signal)).rejects.toThrow(/unavailable/)
  mockRpc.mockClear()
  await expect(readSharedCategoryPreviews(site, "invalid", signal)).rejects.toThrow(/unavailable/)
  expect(mockRpc).not.toHaveBeenCalled()
})