import { act, renderHook, waitFor } from "@testing-library/react"
import { getRecordCategories, getRecords, type RecordCategory } from "@/app/records/actions"
import { saveRecordCategoryOrder } from "@/app/records/category-order-actions"
import { useRecordsData } from "@/app/records/hooks/useRecordsData"

jest.mock("@/app/records/actions", () => ({ getRecordCategories: jest.fn(), getRecords: jest.fn() }))
jest.mock("@/app/records/category-order-actions", () => ({ saveRecordCategoryOrder: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ isLoading: false }) }))

const old: RecordCategory = { id: "one", site_id: "site", name: "Original", created_at: "first", updated_at: "v1", sidebar_position: null,
  template_fields: [], icon: null, description: null }
const sibling: RecordCategory = { ...old, id: "two" }
const oldIds = [old.id, sibling.id], nextIds = [...oldIds].reverse()
const receipt = { id: old.id, previous_updated_at: "v1", updated_at: "v2", sidebar_position: 1 }
const save = jest.mocked(saveRecordCategoryOrder)

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(getRecordCategories).mockResolvedValue({ categories: [old, sibling], error: null })
  jest.mocked(getRecords).mockResolvedValue({ records: [], error: null })
})

it("patches only changed siblings from the one save response, never refreshing records on drop", async () => {
  save.mockResolvedValue({ positions: [receipt] })
  const { result } = renderHook(() => useRecordsData("site"))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => { await result.current.reorderCategories("site", null, oldIds, nextIds) })
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith("site", null, oldIds, nextIds)
  expect(result.current.categories).toEqual([{ ...old, updated_at: "v2", sidebar_position: 1 }, sibling])
  expect(result.current.categories[1]).toBe(sibling)
  expect(getRecordCategories).toHaveBeenCalledTimes(1)
  expect(getRecords).toHaveBeenCalledTimes(1)
})

it.each([false, true])("recovers only categories instead of blessing a stale template (order conflict %s)", async conflict => {
  const updated = { ...old, name: "Changed by a teammate", updated_at: "v4", sidebar_position: 0 }
  jest.mocked(getRecordCategories).mockResolvedValueOnce({ categories: [old, sibling], error: null }).mockResolvedValue({ categories: [updated, sibling], error: null })
  save.mockResolvedValue(conflict ? { error: "Refresh order", conflict: true } : { positions: [{ ...receipt, previous_updated_at: "v3" }] })
  const { result } = renderHook(() => useRecordsData("site"))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => { await result.current.reorderCategories("site", null, oldIds, nextIds) })
  expect(result.current.categories[0]).toEqual(updated)
  expect(getRecordCategories).toHaveBeenCalledTimes(2)
  expect(getRecords).toHaveBeenCalledTimes(1)
})

it("does not issue a reorder after switching workspaces", async () => {
  const { result, rerender } = renderHook(({ site }) => useRecordsData(site), { initialProps: { site: "site" } })
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  const previous = result.current.reorderCategories
  rerender({ site: "other" })
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  expect(await previous("site", null, oldIds, nextIds)).toHaveProperty("error")
  expect(save).not.toHaveBeenCalled()
})