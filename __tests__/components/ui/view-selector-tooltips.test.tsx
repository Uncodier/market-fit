import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { ViewSelector } from "@/app/components/view-selector"
import type { Editor } from "@tiptap/react"
import { ContentEditorToolbar } from "@/app/content/[id]/components/ContentEditorToolbar"
import { RecordToolbar } from "@/app/records/[id]/components/RecordToolbar"

function hoverTrigger(trigger: HTMLElement) {
  const event = new MouseEvent("pointerover", { bubbles: true })
  Object.defineProperty(event, "pointerType", { value: "mouse" })
  fireEvent(trigger, event)
}

describe("ViewSelector", () => {
  it("describes the active view on focus and other views on hover without changing selection", async () => {
    const onViewChange = jest.fn()
    render(<ViewSelector currentView="table" onViewChange={onViewChange} labels={{ kanban: "Board view" }} />)
    const table = screen.getByRole("button", { name: "Table view" })
    act(() => table.focus())
    expect(await screen.findByRole("tooltip", { name: "Table view" })).toBeVisible()
    expect(table).toHaveAttribute("aria-expanded", "false")
    hoverTrigger(table)
    const board = screen.getByRole("button", { name: "Board view" })
    fireEvent.pointerMove(board, { pointerType: "mouse" })
    expect(await screen.findByRole("tooltip", { name: "Board view" })).toBeVisible()
    expect(board).not.toHaveAttribute("title")
    expect(onViewChange).not.toHaveBeenCalled()
  })

  it("expands inline, keeps the trigger at the end, and shows the new view after focus leaves", () => {
    const onViewChange = jest.fn()
    const renderToolbar = (view: "table" | "kanban") => <>
      <ViewSelector currentView={view} onViewChange={onViewChange} labels={{ kanban: "Board view" }} />
      <button>Filters</button>
    </>
    const { rerender } = render(renderToolbar("table"))
    const group = screen.getByRole("group", { name: "View options" })
    const views = within(group)
    const table = views.getByRole("button", { name: "Table view" })
    expect(views.getAllByRole("button")).toEqual([table])
    fireEvent.click(table)
    const board = views.getByRole("button", { name: "Board view" })
    expect(views.getAllByRole("button")).toEqual([board, table])
    fireEvent.click(board)
    expect(onViewChange).toHaveBeenCalledWith("kanban")
    rerender(renderToolbar("kanban"))
    expect(board).toHaveFocus()
    expect(board).toHaveAttribute("aria-pressed", "true")
    expect(table).toHaveAttribute("aria-expanded", "true")
    act(() => screen.getByRole("button", { name: "Filters" }).focus())
    expect(views.getAllByRole("button")).toEqual([board])
    expect(board).toHaveAttribute("aria-expanded", "false")
  })

  it("reveals other options on hover and dismisses on outside press", () => {
    render(<><ViewSelector currentView="table" onViewChange={jest.fn()} /><button>Filters</button></>)
    const trigger = screen.getByRole("button", { name: "Table view" })
    hoverTrigger(trigger)
    expect(screen.getByRole("button", { name: "Kanban view" })).toBeVisible()
    fireEvent.pointerDown(screen.getByRole("button", { name: "Filters" }))
    expect(trigger).toHaveAttribute("aria-expanded", "false")
  })

  it("moves focus horizontally without changing views and restores the active button on Escape", () => {
    const onViewChange = jest.fn()
    render(<ViewSelector currentView="graph" onViewChange={onViewChange} showCalendar showGraph />)
    const graph = screen.getByRole("button", { name: "Graph view" })
    act(() => graph.focus())
    fireEvent.keyDown(graph, { key: "ArrowDown" })
    fireEvent.keyDown(graph, { key: "ArrowLeft" })
    const calendar = screen.getByRole("button", { name: "Calendar view" })
    expect(calendar).toHaveFocus()
    expect(screen.getAllByRole("button")).toHaveLength(4)
    fireEvent.keyDown(calendar, { key: "Escape" })
    expect(graph).toHaveFocus()
    expect(screen.getAllByRole("button")).toEqual([graph])
    expect(onViewChange).not.toHaveBeenCalled()
  })
})

describe("Editor heading tooltips", () => {
  const editor = {
    isActive: (name: unknown, attributes?: { level: number }) => name === "heading" && (!attributes || attributes.level === 2),
    getAttributes: () => ({ level: 2 }),
    can: () => ({ undo: () => false, redo: () => false }),
  } as unknown as Editor

  it.each(["content", "record"])("preserves the %s heading glyph and dropdown while showing its tooltip", async (kind) => {
    render(kind === "content"
      ? <ContentEditorToolbar editor={editor} instructionsEditor={editor} onSave={jest.fn()} isSaving={false}
          onDelete={jest.fn()} activeTab="copy" hasChanges={false} isEditorFocused
          isRightPanelOpen={false} onToggleRightPanel={jest.fn()} />
      : <RecordToolbar editor={editor} activeView="document" hasChanges={false} isSaving={false}
          saveStatus="saved" isEditorFocused isRightPanelOpen onSave={jest.fn()} onReload={jest.fn()}
          onDelete={jest.fn()} onToggleRightPanel={jest.fn()} saveLabel="Save" />)
    const heading = screen.getByRole("button", { name: "Text style" })
    expect(heading).toHaveTextContent("H2")
    expect(heading).toHaveAttribute("data-toolbar-icon-action", "off")
    expect(heading).not.toHaveAttribute("title")
    fireEvent.pointerMove(heading, { pointerType: "mouse" })
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Text style")
    act(() => heading.focus())
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Text style")
    fireEvent.keyDown(heading, { key: "ArrowDown" })
    expect(await screen.findByRole("menuitem", { name: /Heading 2/ })).toBeInTheDocument()
    expect(heading).toHaveAttribute("aria-expanded", "true")
  })
})