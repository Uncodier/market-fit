import { useState } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { CategoryMarkdownTable, CategoryMarkdownToolbar } from "@/app/records/components/CategoryMarkdown"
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

function Category({ category, canEdit = true, hasRows = false, onSave }: {
  category: RecordCategory; canEdit?: boolean; hasRows?: boolean; onSave: SaveCategoryMarkdown
}) {
  const notes = useCategoryMarkdownEditor(category, canEdit, onSave)
  return <>
    <header>{notes.current ? <CategoryMarkdownToolbar editor={notes} /> : <button>Search records</button>}</header>
    <div data-records-scrollport data-testid="records-scroll-body">
      <CategoryMarkdownTable category={category} canEdit={canEdit} editor={notes} hasRows={hasRows}>
        <div onFocusCapture={notes.finishEditing}>
          <button>Table row</button>
        </div>
      </CategoryMarkdownTable>
    </div>
    <div data-testid="below-table" />
    {notes.current?.ready && <button data-category-notes-editor onClick={() => notes.editor?.commands.setContent("<p>Draft notes</p>")}>Set draft</button>}
  </>
}

it("starts at the rows, lets the notes scroll into view, and resets at a different collection", () => {
  const height = jest.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(56)
  const onSave = jest.fn()
  const blankCategory = { ...category, content_markdown: "  " }
  try {
    const { rerender } = render(<Category category={blankCategory} hasRows onSave={onSave} />)
    const body = screen.getByTestId("records-scroll-body")
    const notes = screen.getByRole("region", { name: "Category notes" })
    expect(notes.compareDocumentPosition(screen.getByRole("button", { name: "Table row" })))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(body.scrollTop).toBe(56)
    body.scrollTop = 0
    fireEvent.scroll(body)
    openNotes()
    expect(body.scrollTop).toBe(0)
    expect(screen.getByRole("textbox")).toHaveAttribute("contenteditable", "true")
    rerender(<Category category={{ ...blankCategory, id: "another-collection" }} hasRows onSave={onSave} />)
    expect(body.scrollTop).toBe(56)
    expect(screen.getByRole("textbox")).toHaveAttribute("readonly")
  } finally {
    height.mockRestore()
  }
})

it("shows blank notes immediately when there are no rows", () => {
  const onSave = jest.fn()
  const { rerender } = render(<Category category={category} hasRows onSave={onSave} />)
  const body = screen.getByTestId("records-scroll-body")
  body.scrollTop = 56
  rerender(<Category category={category} onSave={onSave} />)
  expect(body.scrollTop).toBe(0)
  expect(screen.getByRole("textbox", { name: /category notes/i })).toBeInTheDocument()
})

it("settles an incomplete pull to the nearest resting position, not while scrolling or editing", () => {
  const height = jest.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(56)
  try {
    render(<Category category={category} hasRows onSave={jest.fn()} />)
    const body = screen.getByTestId("records-scroll-body")
    const scrollTo = jest.fn()
    body.scrollTo = scrollTo
    const finishScroll = () => fireEvent(body, new Event("scrollend"))

    body.scrollTop = 40
    fireEvent.scroll(body)
    expect(scrollTo).not.toHaveBeenCalled()
    finishScroll()
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 56, behavior: "instant" })
    body.scrollTop = 16
    finishScroll()
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" })
    body.scrollTop = 120
    finishScroll()
    expect(scrollTo).toHaveBeenCalledTimes(2)

    body.scrollTop = 0
    openNotes()
    body.scrollTop = 16
    finishScroll()
    expect(scrollTo).toHaveBeenCalledTimes(2)
  } finally {
    height.mockRestore()
  }
})

it("keeps saved notes above a populated table", () => {
  render(<Category category={{ ...category, content_markdown: "Shared notes" }} hasRows onSave={jest.fn()} />)
  const notes = screen.getByRole("region", { name: "Category notes" })
  expect(notes).toHaveTextContent("Shared notes")
  expect(notes.parentElement!.nextElementSibling).toContainElement(screen.getByRole("button", { name: "Table row" }))
})

function openNotes() {
  const input = screen.getByRole("textbox", { name: /category notes/i })
  expect(input).toHaveClass("border-0", "bg-transparent", "p-0")
  fireEvent.click(input)
  expect(screen.getByRole("textbox")).toHaveAttribute("contenteditable", "true")
}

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