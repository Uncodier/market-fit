import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { CategoryBlockComposer } from "@/app/records/components/CategoryBlockComposer"
import { useCategoryMarkdownEditor } from "@/app/records/hooks/useCategoryMarkdownEditor"
import type { RecordCategory } from "@/app/records/actions"
import messages from "@/app/context/locales/screens/operations-en.json"

jest.mock("@/app/records/actions", () => ({ createRecordCategory: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: keyof typeof messages) => messages[key] || "" }) }))
jest.mock("react-markdown", () => ({ __esModule: true, default: ({ children }: { children: string }) => <p>{children}</p> }))
jest.mock("remark-gfm", () => ({ __esModule: true, default: jest.fn() }))

const category: RecordCategory = { site_id: "site", id: "projects", name: "Projects", template_fields: [],
  updated_at: "v1", created_at: "v1", icon: null, description: null }

function NotesWithBlocks({ onSave, onCreate }: { onSave: () => Promise<{ error?: string }>; onCreate: () => Promise<void> }) {
  const editor = useCategoryMarkdownEditor(category, true, onSave)
  return <><CategoryBlockComposer category={category} editor={editor} canEditNotes canInsert creatingEntry={false}
    createEntry={onCreate} refresh={jest.fn()} />
    <button data-category-notes-editor onClick={() => editor.editor?.chain().setContent("<p>Keep this draft</p><p></p>").focus("end").run()}>Write draft</button></>
}

it("opens the actual block menu from an empty notes paragraph, returns focus on Escape and saves before creating", async () => {
  let finish!: (result: { error?: string }) => void
  const save = jest.fn(() => new Promise<{ error?: string }>(resolve => { finish = resolve }))
  const create = jest.fn().mockResolvedValue(undefined)
  render(<NotesWithBlocks onSave={save} onCreate={create} />)
  fireEvent.click(screen.getByRole("textbox", { name: /category notes/i }))
  fireEvent.click(screen.getByRole("button", { name: "Write draft" }))
  const notes = screen.getByRole("textbox", { name: /category notes/i })
  act(() => { notes.focus() })
  fireEvent.keyDown(notes, { key: "/" })
  const menu = await screen.findByRole("menu", { name: "Insert block" })
  expect(screen.getByRole("menuitem", { name: "New page" })).toBeVisible()
  expect(save).not.toHaveBeenCalled()
  fireEvent.keyDown(menu, { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  await waitFor(() => expect(notes).toHaveFocus())
  expect(notes).toHaveTextContent("Keep this draft")
  expect(create).not.toHaveBeenCalled()
  fireEvent.keyDown(notes, { key: "/" })
  fireEvent.click(await screen.findByRole("menuitem", { name: "New entry" }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledWith(category, "Keep this draft")
  expect(create).not.toHaveBeenCalled()
  await act(async () => { finish({}) })
  expect(create).toHaveBeenCalledTimes(1)
})