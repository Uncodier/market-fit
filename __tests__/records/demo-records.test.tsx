import { render, renderHook, screen, waitFor } from "@testing-library/react"
import { DemoRecordDetail } from "@/app/records/[id]/components/DemoRecordDetail"
import { useRecordsData } from "@/app/records/hooks/useRecordsData"
import { getRecordCategories, getRecords, updateRecord } from "@/app/records/actions"
import { availableDemos } from "@/lib/demo-data/registry"

jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => ({ isLoading: false }) }))
jest.mock("@/app/records/[id]/components/RecordBreadcrumbActions", () => ({ RecordBreadcrumbActions: () => null }))
jest.mock("@/app/records/actions", () => ({ getRecords: jest.fn(), getRecordCategories: jest.fn(), updateRecord: jest.fn() }))

it.each(availableDemos)("loads the collections and their records locally for $id", async ({ id }) => {
  const { result } = renderHook(() => useRecordsData(id))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  const { categories, records, error, saveRecordProperty } = result.current
  expect(error).toBeNull()
  expect(categories.length).toBeGreaterThan(0)
  expect(records.length).toBeGreaterThan(0)
  for (const record of records) {
    expect(record.site_id).toBe(id)
    expect(record.category).toMatchObject({ id: record.category_id, site_id: id })
  }
  expect(await saveRecordProperty(records[0], { title: "Change" })).toEqual({ error: "Demo records are read-only." })
  expect(updateRecord).not.toHaveBeenCalled()
  expect(getRecords).not.toHaveBeenCalled()
  expect(getRecordCategories).not.toHaveBeenCalled()
})

it("opens a sample in its workspace but not in another demo", () => {
  const { rerender } = render(<DemoRecordDetail id="rec-hab-4" siteId="demo-habituall" />)
  expect(screen.getByRole("heading").textContent).toBe("Replace spin bike #4")
  expect(screen.getByText("Studio Roma — spin room")).toBeTruthy()
  expect(screen.queryByText("Demo records are read-only.")).not.toBeInTheDocument()
  rerender(<DemoRecordDetail id="rec-hab-4" siteId="demo-ecom-es-456" />)
  expect(screen.getByRole("heading").textContent).toBe("Record not found in this demo workspace.")
})