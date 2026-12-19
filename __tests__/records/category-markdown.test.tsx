import { useState } from "react"
import type { TiptapEditorHTMLElement } from "@tiptap/core"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { CategoryMarkdown, CategoryMarkdownToolbar } from "@/app/records/components/CategoryMarkdown"
import { useCategoryMarkdownEditor, type SaveCategoryMarkdown } from "@/app/records/hooks/useCategoryMarkdownEditor"
import type { RecordCategory } from "@/app/records/actions"
import { htmlToMarkdown } from "@/app/records/[id]/record-markdown"

jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => children ? <p>{children}</p> : null,
}))
jest.mock("remark-gfm", () => ({ __esModule: true, default: jest.fn() }))

const category: RecordCategory = {
  id: "category", site_id: "site", name: "Projects", icon: null, description: "Short description",
  template_fields: [], created_at: "2026-12-07T00:00:00Z", updated_at: "2026-12-07T00:00:00Z",
}

function Category({ category, canEdit = true, hasRows = false, onSave, onInsertMenu, onSaveResult }: {
  category: RecordCategory; canEdit?: boolean; hasRows?: boolean; onSave: SaveCategoryMarkdown
  onInsertMenu?: () => void; onSaveResult?: (saved: boolean) => void
}) {
  const notes = useCategoryMarkdownEditor(category, canEdit, onSave)
  return <>
    <header>{notes.current ? <CategoryMarkdownToolbar editor={notes} /> : <button>Search records</button>}</header>
    <div data-records-scrollport data-testid="records-scroll-body">
      <h1>{category.name}</h1>
      <CategoryMarkdown category={category} canEdit={canEdit} editor={notes} onInsertMenu={onInsertMenu} />
      <button onFocus={notes.finishEditing}>{hasRows ? "First record" : "Table row"}</button>
    </div>
    <div data-testid="below-table" />
    {onSaveResult && <button data-category-notes-editor onClick={async () => onSaveResult(await notes.save())}>Check save</button>}
    {notes.current?.ready && <button data-category-notes-editor onClick={() => notes.editor?.commands.setContent("<p>Draft notes</p>")}>Set draft</button>}
  </>
}

it.each([false, true])("offers the blank editor without moving the scrollport (has rows: %s)", hasRows => {
  render(<Category category={category} hasRows={hasRows} onSave={jest.fn()} />)
  expect(screen.getByTestId("records-scroll-body").scrollTop).toBe(0)
  openNotes()
  expect(screen.getByRole("textbox")).toHaveAttribute("contenteditable", "true")
})

function openNotes() {
  const input = screen.getByRole("textbox", { name: /category notes/i })
  expect(input).toHaveClass("border-0", "bg-transparent", "p-0")
  fireEvent.click(input)
  expect(screen.getByRole("textbox")).toHaveAttribute("contenteditable", "true")
}

it("keeps saved notes editable when opening and reopening the editor", async () => {
  const onSave = jest.fn().mockResolvedValue({})
  const saved = { ...category, content_markdown: "Existing notes" }
  render(<Category category={saved} onSave={onSave} />)
  for (const reopen of [false, true]) {
    fireEvent.click(screen.getByText("Existing notes"))
    const input = screen.getByRole("textbox")
    expect(input).toHaveTextContent("Existing notes")
    if (!reopen) fireEvent.keyDown(input, { key: "Escape" })
  }
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await screen.findByRole("button", { name: "Search records" })
  expect(onSave).toHaveBeenCalledWith(saved, "Draft notes")
})

it("uses the document toolbar to format and save notes inline", async () => {
  const onSave = jest.fn()
  function SavedCategory() {
    const [current, setCurrent] = useState(category)
    return <Category category={current} onSave={async (original, markdown) => {
      onSave(original, markdown)
      setCurrent({ ...original, content_markdown: markdown || null })
      return {}
    }} />
  }

  render(<SavedCategory />)
  openNotes()
  expect(screen.queryByRole("button", { name: "Search records" })).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Text style" })).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Code block" })).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Add image" })).toBeDisabled()
  expect(screen.queryByRole("button", { name: "Delete record" })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  const toolbar = screen.getByRole("button", { name: "Save" }).closest("[data-toolbar-icon-actions]")
  expect(toolbar).toHaveClass("min-w-0", "overflow-x-auto")
  for (const standaloneStyle of ["h-[var(--workspace-header-height)]", "border-b", "py-2", "pl-5", "pr-4"]) {
    expect(toolbar).not.toHaveClass(standaloneStyle)
  }
  expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Align center" }))
  expect(screen.getByText("Draft notes")).toHaveStyle({ textAlign: "center" })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(await screen.findByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(onSave).toHaveBeenCalledWith(category, '<p style="text-align: center">Draft notes</p>')
})

it("still lets the user discard the draft with Escape", () => {
  const onSave = jest.fn()
  render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" })
  expect(screen.getByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
})

it("shows saved notes but no editing controls to a viewer", () => {
  const { rerender } = render(<Category category={category} canEdit={false} onSave={jest.fn()} />)
  expect(screen.queryByRole("region", { name: "Category notes" })).not.toBeInTheDocument()
  rerender(<Category category={{ ...category, content_markdown: "Shared notes" }} canEdit={false} onSave={jest.fn()} />)
  expect(screen.getByText("Shared notes")).toBeInTheDocument()
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
})

it("retains the draft after a version conflict and reloads on request", async () => {
  const onSave = jest.fn().mockResolvedValue({ error: "Category changed elsewhere", conflict: true })
  const { rerender } = render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  rerender(<Category category={{ ...category, content_markdown: "New notes", updated_at: "next" }} onSave={onSave} />)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save" })) })
  expect(await screen.findByRole("alert")).toHaveTextContent("Category changed elsewhere")
  expect(onSave).toHaveBeenCalledWith(category, "Draft notes")
  expect(screen.getByRole("textbox")).toHaveTextContent("Draft notes")
  await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled())
  fireEvent.click(screen.getByRole("button", { name: "Reload" }))
  expect(screen.getByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(screen.getByText("New notes")).toBeInTheDocument()
})

it("does not carry the draft into another category", () => {
  const onSave = jest.fn()
  const { rerender } = render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  rerender(<Category category={{ ...category, id: "second" }} onSave={onSave} />)
  expect(screen.queryByRole("group", { name: "Markdown formatting" })).not.toBeInTheDocument()
  expect(screen.getByRole("textbox")).toHaveValue("")
  expect(onSave).not.toHaveBeenCalled()
})

it("closes a clean edit when keyboard focus returns to the table", () => {
  const onSave = jest.fn()
  render(<Category category={category} onSave={onSave} />)
  const section = screen.getByRole("region", { name: "Category notes" })
  expect(section).toHaveClass("min-h-10")
  expect(screen.getByRole("textbox")).toHaveClass("min-h-10")
  openNotes()
  expect(screen.getByRole("textbox")).toHaveClass("!min-h-10")
  fireEvent.focus(screen.getByRole("button", { name: "Table row" }))
  expect(screen.getByRole("region", { name: "Category notes" })).toBe(section)
  expect(screen.getByRole("textbox")).toHaveClass("min-h-10")
  expect(screen.getByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
})

it("saves once when a table interaction both focuses and clicks a row", async () => {
  const onSave = jest.fn().mockResolvedValue({})
  render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  const row = screen.getByRole("button", { name: "Table row" })
  act(() => { fireEvent.focus(row); fireEvent.click(row) })
  expect(await screen.findByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave).toHaveBeenCalledWith(category, "Draft notes")
})

it("keeps the draft if leaving for the table fails to save", async () => {
  const onSave = jest.fn().mockResolvedValue({ error: "Save failed" })
  render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  fireEvent.click(screen.getByRole("button", { name: "Table row" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Save failed")
  expect(screen.getByRole("textbox")).toHaveTextContent("Draft notes")
  fireEvent.click(screen.getByRole("button", { name: "Table row" }))
  expect(onSave).toHaveBeenCalledTimes(1)
})

it("keeps the editor open for its portaled text style menu and saves on a click below the table", async () => {
  const onSave = jest.fn().mockResolvedValue({})
  render(<Category category={category} onSave={onSave} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: "Set draft" }))
  fireEvent.keyDown(screen.getByRole("button", { name: "Text style" }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: /Heading 2/ }))
  expect(screen.getByRole("group", { name: "Markdown formatting" })).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByTestId("below-table"))
  expect(await screen.findByRole("button", { name: "Search records" })).toBeInTheDocument()
  expect(onSave).toHaveBeenCalledWith(category, "## Draft notes")
})

it("stores record-toolbar code blocks and lists as Markdown", () => {
  expect(htmlToMarkdown("<ol><li><p>First</p></li><li><p>Second</p></li></ol><pre><code>a\nb</code></pre>",
    { documentBlocks: true })).toBe("1. First\n2. Second\n\n```\na\nb\n```")
})

function pasteText(text: string) {
  fireEvent.paste(screen.getByRole("textbox"), {
    clipboardData: { getData: (type: string) => type === "text/plain" ? text : "" },
  })
}

function pressSlash(init: KeyboardEventInit = {}) {
  return fireEvent.keyDown(screen.getByRole("textbox"), { key: "/", code: "Slash", ...init })
}

function checkSave() {
  return act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check save" })) })
}

it("opens from a new paragraph without saving or inserting the slash into the markdown", async () => {
  const onSave = jest.fn().mockResolvedValue({}), onInsertMenu = jest.fn(), onSaveResult = jest.fn()
  render(<Category category={category} {...{ onSave, onInsertMenu, onSaveResult }} />)
  openNotes()
  pasteText("A draft before the menu")
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", keyCode: 13 })
  expect(pressSlash({ code: "Digit7", shiftKey: true })).toBe(false)
  expect(onInsertMenu).toHaveBeenCalledTimes(1)
  expect(onSave).not.toHaveBeenCalled()
  await checkSave()
  expect(onSave).toHaveBeenCalledWith(category, "A draft before the menu")
  expect(onSaveResult).toHaveBeenCalledWith(true)
})

it("does not consume slash in text, URLs, or a non-collapsed selection", () => {
  const onInsertMenu = jest.fn()
  render(<Category category={category} onSave={jest.fn()} onInsertMenu={onInsertMenu} />)
  openNotes()
  // Start the selection in an empty paragraph and extend it into the following text.
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", keyCode: 13 })
  pasteText("an ordinary word")
  expect(pressSlash()).toBe(true)
  pasteText(" https://example.com")
  expect(pressSlash()).toBe(true)
  const { editor } = screen.getByRole("textbox") as TiptapEditorHTMLElement
  act(() => { editor!.commands.setTextSelection({ from: 1, to: 4 }) })
  expect(editor!.state.selection.empty).toBe(false)
  expect(editor!.state.selection.$from.parent.content.size).toBe(0)
  expect(pressSlash()).toBe(true)
  expect(onInsertMenu).not.toHaveBeenCalled()
})

it.each(["Code block", "Bullet list", "Quote"])("does not consume slash in an empty %s", style => {
  const onInsertMenu = jest.fn()
  render(<Category category={category} onSave={jest.fn()} onInsertMenu={onInsertMenu} />)
  openNotes()
  fireEvent.click(screen.getByRole("button", { name: style }))
  expect(pressSlash()).toBe(true)
  expect(onInsertMenu).not.toHaveBeenCalled()
})

it("leaves shortcuts, composition and ordinary slash without an insertion callback untouched", () => {
  const onInsertMenu = jest.fn(), onSave = jest.fn()
  const { rerender } = render(<Category category={category} {...{ onSave, onInsertMenu }} />)
  openNotes()
  for (const init of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    expect(pressSlash(init)).toBe(true)
  }
  fireEvent.compositionStart(screen.getByRole("textbox"))
  expect(pressSlash()).toBe(true)
  fireEvent.compositionEnd(screen.getByRole("textbox"))
  expect(onInsertMenu).not.toHaveBeenCalled()
  rerender(<Category category={category} onSave={onSave} />)
  expect(pressSlash()).toBe(true)
})

it("returns true without writing for both inactive and clean notes", async () => {
  const onSaveResult = jest.fn(), onSave = jest.fn()
  render(<Category category={category} {...{ onSave, onSaveResult }} />)
  await checkSave()
  openNotes()
  await checkSave()
  expect(onSaveResult.mock.calls).toEqual([[true], [true]])
  expect(onSave).not.toHaveBeenCalled()
  expect(screen.getByRole("button", { name: "Search records" })).toBeInTheDocument()
})

it("blocks insertion while saving and does not join or repeat an in-flight save", async () => {
  let finish!: (value: { error?: string }) => void
  const onSave = jest.fn(() => new Promise<{ error?: string }>(resolve => { finish = resolve }))
  const onSaveResult = jest.fn(), onInsertMenu = jest.fn()
  render(<Category category={category} {...{ onSave, onSaveResult, onInsertMenu }} />)
  openNotes()
  pasteText("Draft")
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", keyCode: 13 })
  await checkSave()
  expect(onSaveResult).not.toHaveBeenCalled()
  expect(pressSlash()).toBe(true)
  expect(onInsertMenu).not.toHaveBeenCalled()
  await checkSave()
  expect(onSaveResult.mock.calls).toEqual([[false]])
  expect(onSave).toHaveBeenCalledTimes(1)
  await act(async () => finish({}))
  expect(onSaveResult.mock.calls).toEqual([[false], [true]])
})

it.each([
  ["failure", jest.fn().mockResolvedValueOnce({ error: "Write failed" }), "Write failed"],
  ["rejection", jest.fn().mockRejectedValueOnce(new Error("offline")), "Could not save category notes"],
  ["conflict", jest.fn().mockResolvedValueOnce({ conflict: true }), "changed elsewhere"],
] as const)("returns false and preserves a draft after %s; insertion cannot retry", async (kind, onSave, error) => {
  const onSaveResult = jest.fn(), onInsertMenu = jest.fn()
  render(<Category category={category} {...{ onSave, onSaveResult, onInsertMenu }} />)
  openNotes()
  pasteText("Keep this draft")
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", keyCode: 13 })
  await checkSave()
  expect(await screen.findByRole("alert")).toHaveTextContent(error)
  expect(screen.getByRole("textbox")).toHaveTextContent("Keep this draft")
  await checkSave()
  expect(onSaveResult.mock.calls).toEqual([[false], [false]])
  expect(onSave).toHaveBeenCalledTimes(1)
  if (kind === "conflict") {
    expect(pressSlash()).toBe(true)
    expect(onInsertMenu).not.toHaveBeenCalled()
  } else {
    // An explicit Save still lets the user retry an ordinary error.
    onSave.mockResolvedValueOnce({})
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByRole("button", { name: "Search records" })).toBeInTheDocument()
    expect(onSave).toHaveBeenCalledTimes(2)
  }
})