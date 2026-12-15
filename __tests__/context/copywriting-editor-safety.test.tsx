import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { FormProvider, useForm } from "react-hook-form"
import { CopywritingSection } from "@/app/components/settings/CopywritingSection"
import { useCopywritingSection } from "@/app/components/settings/use-copywriting-section"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import { copywritingService } from "@/app/context/copywriting-actions"

let mockSiteId = "site-1"
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: mockSiteId } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/context/copywriting-actions", () => ({
  copywritingService: { getCopywritingItems: jest.fn(), deleteCopywritingItem: jest.fn() },
}))

const read = jest.mocked(copywritingService.getCopywritingItems)
const remove = jest.mocked(copywritingService.deleteCopywritingItem)
const item = { id: "copy-1", title: "Saved copy", content: "Contents", copy_type: "tweet" as const }

function Wrapper({ children }: { children: ReactNode }) {
  const form = useForm<SiteFormValues>({ defaultValues: { copywriting: [] } })
  return <FormProvider {...form}>{children}</FormProvider>
}

beforeEach(() => {
  mockSiteId = "site-1"
  jest.resetAllMocks()
})

it.each(["error response", "rejection"])("requires a successful retry after a load %s", async failure => {
  if (failure === "rejection") read.mockRejectedValueOnce(new Error("Offline"))
  else read.mockResolvedValueOnce({ success: false, error: "Offline" })
  read.mockResolvedValueOnce({ success: true, data: [item] })
  const save = jest.fn()
  render(<CopywritingSection active onSave={save} />, { wrapper: Wrapper })
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your copy.")
  expect(screen.queryByRole("button", { name: "Add Copy Item" })).not.toBeInTheDocument()
  expect(read).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(await screen.findByText("Saved copy")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Add Copy Item" })).toBeEnabled()
  expect(save).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
})

it("ignores a late successful read from the previous site and blocks writes at the failed site", async () => {
  let finish!: (value: Awaited<ReturnType<typeof read>>) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ success: false, error: "Unavailable" })
  const save = jest.fn()
  const { result, rerender } = renderHook(() => useCopywritingSection({ active: true, onSave: save }), { wrapper: Wrapper })
  mockSiteId = "site-2"
  rerender()
  await waitFor(() => expect(result.current.loadFailed).toBe(true))
  await act(async () => { finish({ success: true, data: [item] }) })
  await act(async () => {
    result.current.addCopywritingItem()
    await result.current.handleSaveCopywritingItem(0)
    await result.current.removeCopywritingItem(0)
  })
  expect(result.current.loadFailed).toBe(true)
  expect(result.current.form.getValues("copywriting")).toEqual([])
  expect(save).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
})

it("retains the last persisted card on failed explicit removal and removes it on success", async () => {
  read.mockResolvedValueOnce({ success: true, data: [item] })
  remove.mockResolvedValueOnce({ success: false, error: "Denied" }).mockResolvedValueOnce({ success: true })
  const { result } = renderHook(() => useCopywritingSection({ active: true }), { wrapper: Wrapper })
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(() => result.current.removeCopywritingItem(0))
  expect(result.current.copywritingList).toHaveLength(1)
  await act(() => result.current.removeCopywritingItem(0))
  expect(remove).toHaveBeenLastCalledWith("site-1", "copy-1")
  expect(result.current.form.getValues("copywriting")).toEqual([])
})

it("keeps a draft on save failure and obtains its persisted ID after a successful save", async () => {
  read.mockResolvedValueOnce({ success: true, data: [] }).mockResolvedValueOnce({ success: true, data: [item] })
  const save = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { result } = renderHook(() => useCopywritingSection({ active: true, onSave: save }), { wrapper: Wrapper })
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  act(() => result.current.addCopywritingItem())
  act(() => result.current.updateCopywritingItem(0, "title", item.title))
  act(() => result.current.updateCopywritingItem(0, "content", item.content))
  await act(() => result.current.handleSaveCopywritingItem(0))
  expect(result.current.copywritingList[0]).toMatchObject({ title: item.title, content: item.content })
  expect(read).toHaveBeenCalledTimes(1)
  await act(() => result.current.handleSaveCopywritingItem(0))
  expect(result.current.copywritingList[0].id).toBe(item.id)
})