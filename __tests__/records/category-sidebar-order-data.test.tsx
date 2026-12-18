import { act, renderHook, waitFor } from "@testing-library/react"
import { getRecordCategories, getRecords, updateRecordCategory, type RecordCategory } from "@/app/records/actions"
import { saveRecordCategoryOrder, saveRecordCategoryParent } from "@/app/records/category-order-actions"
import { useRecordsData } from "@/app/records/hooks/useRecordsData"

jest.mock("@/app/records/actions", () => ({ getRecordCategories: jest.fn(), getRecords: jest.fn(), updateRecordCategory: jest.fn() }))
jest.mock("@/app/records/category-order-actions", () => ({ saveRecordCategoryOrder: jest.fn(), saveRecordCategoryParent: jest.fn() }))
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

describe("sidebar reparent", () => {
  const move = jest.mocked(saveRecordCategoryParent)
  const fresh = { ...old, parent_category_id: sibling.id, sidebar_position: null, updated_at: "v2" }

  it.each([true, false])("reconciles a confirmed or conflicting move with a category-only read (success: %s)", async success => {
    const updated = success ? fresh : { ...old, name: "Changed elsewhere", updated_at: "v4" }
    const outcome = success ? {} : { error: "Tree changed", conflict: true }
    const parent = { ...sibling, updated_at: "parentVersion" }
    jest.mocked(getRecordCategories).mockResolvedValueOnce({ categories: [old, parent], error: null })
      .mockResolvedValue({ categories: [updated, parent], error: null })
    move.mockResolvedValue(outcome)
    const { result } = renderHook(() => useRecordsData("site"))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => { expect(await result.current.reparentCategory(old,parent)).toEqual(success ? {} : { error: outcome.error }) })
    expect(move).toHaveBeenCalledTimes(1)
    expect(move).toHaveBeenCalledWith("site",old.id,parent.id,old.updated_at,parent.updated_at)
    expect(result.current.categories).toEqual([updated,parent])
    expect(getRecords).toHaveBeenCalledTimes(1)
  })

  it("rejects cross-site inputs and does not start a move from a stale handler", async () => {
    const { result, rerender } = renderHook(({ site }) => useRecordsData(site), { initialProps: { site: "site" } })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(await result.current.reparentCategory(old,{ ...sibling, site_id: "other" })).toHaveProperty("error")
    const previous = result.current.reparentCategory
    rerender({ site: "other" })
    expect(await previous(old,sibling)).toHaveProperty("error")
    expect(move).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.isLoading).toBe(false))
  })

  it("never publishes a delayed reparent read after leaving and re-entering the workspace", async () => {
    let resolve!: (result: Awaited<ReturnType<typeof getRecordCategories>>) => void
    move.mockResolvedValue({})
    const { result, rerender } = renderHook(({ site }) => useRecordsData(site), { initialProps: { site: "site" } })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    jest.mocked(getRecordCategories).mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const pending = result.current.reparentCategory(old,sibling)
    await waitFor(() => expect(getRecordCategories).toHaveBeenCalledTimes(2))
    rerender({ site: "other" })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    rerender({ site: "site" })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      resolve({ categories: [fresh,sibling], error: null })
      expect(await pending).toHaveProperty("error")
    })
    expect(result.current.categories).toEqual([old,sibling])
  })
})

it("writes only the selected header property with the category's saved version", async () => {
  const updated = { ...old, icon: "🚀", updated_at: "v2" }
  jest.mocked(updateRecordCategory).mockResolvedValue({ category: updated })
  jest.mocked(getRecordCategories).mockResolvedValueOnce({ categories: [old], error: null })
    .mockResolvedValue({ categories: [updated], error: null })
  const { result } = renderHook(() => useRecordsData(old.site_id))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => { await result.current.saveCategoryAppearance(old, { icon: "🚀" }) })
  expect(updateRecordCategory).toHaveBeenCalledWith(old.id, { icon: "🚀" }, old.updated_at)
  expect(result.current.categories[0]).toEqual(updated)
  expect(await result.current.saveCategoryAppearance({ ...old, site_id: "other" }, { icon: "📂" })).toHaveProperty("error")
  expect(updateRecordCategory).toHaveBeenCalledTimes(1)
})