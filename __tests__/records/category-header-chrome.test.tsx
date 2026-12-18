import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { CategoryHeaderChrome } from "@/app/records/components/CategoryHeaderChrome"
import type { RecordCategory } from "@/app/records/actions"
import { addRecordCategoryComment, getRecordCategoryComments } from "@/app/records/category-presentation-actions"

jest.mock("@/app/records/category-presentation-actions", () => ({ addRecordCategoryComment: jest.fn(), getRecordCategoryComments: jest.fn() }))
beforeAll(() => { global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } })
beforeEach(() => { list.mockReset(); add.mockReset(); save.mockReset() })

const category: RecordCategory = {
  id: "f58cab67-11fd-485e-9af9-fbf6a81bbbb5", site_id: "db51dc68-7d42-4508-bbee-b7b3dd7ee683", icon: null, cover_preset: null,
  name: "Suppliers", description: null, template_fields: [], created_at: "2026-12-01", updated_at: "2026-12-01",
}
const other = { id: "e3592302-4614-4dc0-a24a-fe11be0a9f4e", body: "Please review.", is_mine: false, created_at: "2026-12-01T01:00:00Z" }
const mine = { ...other, id: "c8c2b3b9-90e2-4df1-aa2b-d686fca36548", is_mine: true, body: "Reviewed." }
const list = jest.mocked(getRecordCategoryComments)
const add = jest.mocked(addRecordCategoryComment)
const save = jest.fn<Promise<{ error?: string }>, [RecordCategory, Pick<Partial<RecordCategory>, "icon" | "cover_preset">]>()
const chrome = (changes: Partial<RecordCategory> = {}, canEdit = true) =>
  <CategoryHeaderChrome category={{ ...category, ...changes }} canEdit={canEdit} onSave={save} />
const button = (name: string) => screen.getByRole("button", { name })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { resolve, promise }
}

it("keeps pre-rollout editing to icons only and never queries demo categories even with edit permission", () => {
  const ui = render(chrome({ cover_preset: undefined }), { wrapper: LocalizationProvider })
  expect(screen.getAllByRole("button")).toEqual([button("Add icon")])
  ui.rerender(chrome({ cover_preset: undefined }, false))
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  ui.rerender(chrome({ site_id: "demo-habituall", cover_preset: "sage", icon: "📚" }))
  expect(screen.getByText("📚")).toBeVisible()
  expect(screen.getByRole("img", { name: "Cover: Sage" })).toBeVisible()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(list).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

it("uses the existing emoji picker for add and change, reports failures and waits for saved props", async () => {
  const pending = deferred<{ error?: string }>()
  save.mockImplementationOnce(() => pending.promise).mockRejectedValueOnce(new Error("transport"))
  const ui = render(chrome(), { wrapper: LocalizationProvider })
  async function choose(label: string) {
    fireEvent.click(button(label))
    fireEvent.change(screen.getByRole("textbox", { name: "Search emojis" }), { target: { value: "mexico" } })
    const symbol = await screen.findByRole("button", { name: "flag: Mexico" })
    await act(async () => { fireEvent.click(symbol) })
  }
  await choose("Add icon")
  expect(save).toHaveBeenCalledWith(category, { icon: "🇲🇽" })
  expect(button("Add icon")).toBeDisabled()
  expect(button("Add cover")).toBeDisabled()
  expect(screen.queryByText("🇲🇽")).not.toBeInTheDocument()
  await act(async () => pending.resolve({}))
  ui.rerender(chrome({ icon: "🇲🇽" }))
  expect(button("Change icon")).toHaveTextContent("🇲🇽")
  await choose("Change icon")
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the change.")
})

it("confirms cover add, change and removal without displaying failed or pending changes", async () => {
  const pending = deferred<{ error?: string }>()
  save.mockResolvedValueOnce({ error: "Page changed. Try again." }).mockReturnValueOnce(pending.promise).mockResolvedValue({})
  const ui = render(chrome(), { wrapper: LocalizationProvider })
  fireEvent.click(button("Add cover"))
  fireEvent.click(screen.getByRole("radio", { name: "Dusk" }))
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(button("Save cover"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Page changed. Try again.")
  expect(screen.queryByRole("img", { name: "Cover: Dusk", hidden: true })).not.toBeInTheDocument()
  fireEvent.click(button("Save cover"))
  expect(button("Saving...")).toBeDisabled()
  await act(async () => pending.resolve({}))
  expect(save).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenLastCalledWith(category, { cover_preset: "dusk" })
  ui.rerender(chrome({ cover_preset: "dusk" }))
  expect(screen.getByRole("img", { name: "Cover: Dusk" })).toBeVisible()
  fireEvent.click(button("Change cover"))
  fireEvent.click(screen.getByRole("radio", { name: "Sand" }))
  await act(async () => fireEvent.click(button("Save cover")))
  expect(save).toHaveBeenLastCalledWith({ ...category, cover_preset: "dusk" }, { cover_preset: "sand" })
  ui.rerender(chrome({ cover_preset: "sand" }))
  fireEvent.click(button("Change cover"))
  fireEvent.click(screen.getByRole("radio", { name: "No cover" }))
  expect(save).toHaveBeenCalledTimes(3)
  await act(async () => fireEvent.click(button("Remove cover")))
  expect(save).toHaveBeenLastCalledWith({ ...category, cover_preset: "sand" }, { cover_preset: null })
  ui.rerender(chrome())
  expect(screen.queryByRole("img")).not.toBeInTheDocument()
})

it("lets readers open Comments on demand, retry a failed read and see attribution without a composer", async () => {
  list.mockResolvedValueOnce({ error: "Unavailable" }).mockResolvedValueOnce({ comments: [mine, other] })
  render(chrome({ cover_preset: "slate", icon: "📚" }, false), { wrapper: LocalizationProvider })
  expect(screen.getAllByRole("button")).toEqual([button("Comments")])
  expect(list).not.toHaveBeenCalled()
  fireEvent.click(button("Comments"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable")
  expect(screen.queryByText("No comments yet.")).not.toBeInTheDocument()
  fireEvent.click(button("Retry"))
  const rows = await screen.findAllByRole("listitem")
  expect(rows.map(row => row.textContent)).toEqual([expect.stringContaining("You"), expect.stringContaining("Workspace member")])
  expect(rows[1].querySelector("time")).toHaveAttribute("datetime", other.created_at)
  expect(rows[1]).toHaveTextContent(other.body)
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  expect(add).not.toHaveBeenCalled()
})

it("preserves a failed draft, prevents double posts and shows only the attributed row returned by storage", async () => {
  const pending = deferred<Awaited<ReturnType<typeof add>>>()
  list.mockResolvedValue({ comments: [] })
  add.mockRejectedValueOnce(new Error("network")).mockReturnValueOnce(pending.promise)
  render(chrome(), { wrapper: LocalizationProvider })
  fireEvent.click(button("Add comment"))
  expect(await screen.findByText("No comments yet.")).toBeVisible()
  const draft = screen.getByRole("textbox", { name: "Write a comment…" })
  expect(draft).toHaveAttribute("maxlength", "2000")
  fireEvent.change(draft, { target: { value: "   " } })
  expect(button("Post comment")).toBeDisabled()
  fireEvent.change(draft, { target: { value: " Reviewed. " } })
  fireEvent.click(button("Post comment"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not confirm")
  expect(draft).toHaveValue(" Reviewed. ")
  const form = draft.closest("form")!
  act(() => { fireEvent.submit(form); fireEvent.submit(form) })
  expect(add).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenLastCalledWith(category.id, "Reviewed.")
  expect(screen.queryByRole("listitem")).not.toBeInTheDocument()
  expect(button("Posting…")).toBeDisabled()
  await act(async () => pending.resolve({ comment: mine }))
  const row = screen.getByRole("listitem")
  expect(within(row).getByText("You")).toBeVisible()
  expect(within(row).getByText("Reviewed.")).toBeVisible()
  expect(draft).toHaveValue("")
})

it("discards dialogs, drafts and late reads when switching categories or reopening", async () => {
  const first = deferred<Awaited<ReturnType<typeof list>>>()
  const second = deferred<Awaited<ReturnType<typeof list>>>()
  list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValue({ comments: [] })
  const ui = render(chrome(), { wrapper: LocalizationProvider })
  fireEvent.click(button("Add comment"))
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "private draft" } })
  ui.rerender(chrome({ id: "60e2cd21-e4ab-4b43-9d1e-9515468af8a3" }))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  fireEvent.click(button("Add comment"))
  expect(screen.getByRole("textbox")).toHaveValue("")
  await act(async () => first.resolve({ comments: [other] }))
  expect(screen.queryByText(other.body)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: /close/i }))
  fireEvent.click(button("Add comment"))
  await screen.findByText("No comments yet.")
  await act(async () => second.resolve({ error: "Stale error" }))
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("does not carry an in-flight comment or late save error into the newly selected page", async () => {
  const write = deferred<Awaited<ReturnType<typeof add>>>()
  const appearance = deferred<{ error?: string }>()
  list.mockResolvedValue({ comments: [] })
  add.mockReturnValueOnce(write.promise)
  save.mockReturnValueOnce(appearance.promise)
  const ui = render(chrome(), { wrapper: LocalizationProvider })
  fireEvent.click(button("Add comment"))
  await screen.findByText("No comments yet.")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: mine.body } })
  fireEvent.click(button("Post comment"))
  const another = { id: "ea9a898b-4701-4df2-af43-c1d6cea1218b" }
  ui.rerender(chrome(another))
  fireEvent.click(button("Add comment"))
  await screen.findByText("No comments yet.")
  await act(async () => write.resolve({ comment: mine }))
  expect(screen.queryByText(mine.body)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: /close/i }))
  fireEvent.click(button("Add cover"))
  fireEvent.click(screen.getByRole("radio", { name: "Sand" }))
  fireEvent.click(button("Save cover"))
  ui.rerender(chrome())
  fireEvent.click(button("Add cover"))
  await act(async () => appearance.resolve({ error: "Other page save failed." }))
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  expect(screen.getByRole("dialog", { name: "Add cover" })).toBeVisible()
})