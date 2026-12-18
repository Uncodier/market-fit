import { randomUUID } from "node:crypto"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import RecordDetailPage from "@/app/records/[id]/record-item-client"
import type { ComponentProps } from "react"
import type { RecordToolbar } from "@/app/records/[id]/components/RecordToolbar"
import type { DatePicker } from "@/app/components/ui/date-picker"
import { recordFieldDate, serializeRecordFieldDate } from "@/app/records/lib/field-values"
import { insightRecord, previewField } from "./insights-test-fixtures"
import { getRecordById, updateRecord, type RecordItem } from "@/app/records/actions"
import { openRecordFromView } from "@/app/records/lib/record-navigation"
import { changeRecordCategoryProperty } from "@/app/records/[id]/category-property-action"
import {
  getRecordDiagram,
  saveRecordDiagram,
} from "@/app/records/[id]/diagram-actions"

const recordId = "00000000-0000-4000-8000-000000000100"
const siteId = "00000000-0000-4000-8000-000000000200"
const categoryId = "00000000-0000-4000-8000-000000000300"
const site = { currentSite: { id: siteId }, isLoading: false }
const savedVersion = "2026-01-01T00:00:01.123456Z"
function openedRecord(): RecordItem {
  const timestamp = "2026-01-01T00:00:00Z"
  return insightRecord({ id: recordId, site_id: siteId, category_id: categoryId, record_can_edit: true,
    title: "Original title", status: "draft", created_at: timestamp, updated_at: timestamp,
    category: { id: categoryId, site_id: siteId, name: "Reports", icon: null, description: null,
      created_at: timestamp, updated_at: timestamp, primary_date_field_id: "day",
      template_fields: [{ id: "day", name: "day", type: "date", label: "Reporting date" }] },
  })
}
const push = jest.fn()
const router = { push }
const editor = {
  isFocused: false,
  isEmpty: true,
  commands: { setContent: jest.fn() },
}
let mockEditorUpdate: ((event: { editor: { getHTML: () => string } }) => void) | undefined
let mockSearchParams: URLSearchParams
let mockCategoryAccess = false

jest.mock("@/app/records/[id]/category-property-action", () => ({ changeRecordCategoryProperty: jest.fn() }))
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => ({
  siteId, capabilities: { update: mockCategoryAccess }, can: () => mockCategoryAccess,
}) }))

jest.mock("next/navigation", () => ({
  useParams: () => ({ id: recordId }),
  useRouter: () => router,
  useSearchParams: () => mockSearchParams,
}))
jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => site,
  useOptionalSite: () => site,
}))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key }),
}))
jest.mock("sonner", () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}))
jest.mock("@tiptap/react", () => ({
  EditorContent: () => null,
  useEditor: (options: { onUpdate: typeof mockEditorUpdate }) => {
    mockEditorUpdate = options.onUpdate
    return editor
  },
}))
jest.mock("@/app/content/utils", () => ({ markdownToHTML: (value: string) => value }))
jest.mock("react-markdown", () => ({ __esModule: true, default: ({ children }: { children: string }) => <p>{children}</p> }))
jest.mock("remark-gfm", () => ({ __esModule: true, default: () => undefined }))
jest.mock("@/app/records/actions", () => ({
  getRecords: jest.fn().mockResolvedValue({ records: [], error: null }),
  getRecordById: jest.fn(),
  updateRecord: jest.fn(),
  deleteRecord: jest.fn(),
}))
jest.mock("@/app/records/[id]/diagram-actions", () => ({
  getRecordDiagram: jest.fn(),
  saveRecordDiagram: jest.fn(),
}))
jest.mock("@/app/records/[id]/components/RecordDetailSkeleton", () => ({
  RecordDetailSkeleton: () => <div>Loading record</div>,
}))
jest.mock("@/app/records/[id]/components/RecordToolbar", () => ({
  RecordToolbar: ({ accessAction, hasChanges, isSaving, onSave, onToggleRightPanel, saveStatus }: ComponentProps<typeof RecordToolbar>) => (
    <div>
      {accessAction}
      <button type="button" onClick={onSave} disabled={!hasChanges || isSaving || saveStatus === "conflict"}>Save changes</button>
      <button type="button" onClick={onToggleRightPanel}>Toggle insights</button>
      <span role="status">{saveStatus}</span>
    </div>
  ),
}))
jest.mock("@/app/records/[id]/components/RecordMemberAccess", () => ({
  RecordMemberAccess: ({ documentSettled }: { documentSettled: boolean }) => <button disabled={!documentSettled}>New share</button>,
}))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {}, loading: false }) }))
jest.mock("@/app/records/[id]/components/use-relation-options", () => ({
  useRelationOptions: () => ({ relationOptions: {}, relationErrors: {}, handleSearchChange: jest.fn() }),
}))
jest.mock("@/app/components/ui/date-picker", () => ({
  DatePicker: ({ date, setDate }: ComponentProps<typeof DatePicker>) => (
    <input aria-label="Reporting date" type="date" value={serializeRecordFieldDate(date) ?? ""}
      onChange={event => setDate(recordFieldDate(event.target.value)!)} />
  ),
}))
jest.mock("@/app/records/[id]/components/RecordRightPanel", () => ({
  RecordRightPanel: ({ record }: { record: RecordItem }) => <aside aria-label="Record insights">
    Saved reporting date: {record.data.day ?? "None"}
  </aside>,
}))
jest.mock("@/app/assets/actions", () => ({ uploadAssetFile: jest.fn() }))
jest.mock("@/app/records/[id]/components/record-diagram/RecordNodeMarkdownPreview", () => ({
  RecordNodeMarkdownPreview: () => null,
}))

describe("record detail view switch", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, value: randomUUID })
  })

  beforeEach(() => {
    jest.clearAllMocks()
    mockCategoryAccess = false
    mockSearchParams = new URLSearchParams()
    jest.mocked(getRecordById).mockResolvedValue({ record: openedRecord(), error: null })
    jest.mocked(getRecordDiagram).mockResolvedValue({
      diagram: {
        revision: 0,
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [],
        edges: [],
      },
      error: null,
    })
    jest.mocked(updateRecord).mockImplementation(async (_id, changes) => ({ record: { ...openedRecord(), ...changes, updated_at: savedVersion } }))
    jest.mocked(saveRecordDiagram).mockResolvedValue({
      success: true,
      revision: 1,
      changedNodeIds: [],
    })
  })

  it("allows both sibling links without prompting or saving when just viewing a record", async () => {
    const currentId = "00000000-0000-4000-8000-000000000100"
    const href = openRecordFromView("00000000-0000-4000-8000-000000000200", currentId, [
      "00000000-0000-4000-8000-000000000099", currentId, "00000000-0000-4000-8000-000000000102",
    ])
    mockSearchParams = new URLSearchParams(href.split("?")[1])
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false)
    try {
      render(<><div id="record-breadcrumb-actions" /><RecordDetailPage /></>)
      const previous = await screen.findByRole("link", { name: "Previous record" })
      const next = screen.getByRole("link", { name: "Next record" })
      const follow = jest.fn((event: Event) => event.preventDefault()) // Stop jsdom's default navigation after the guard.
      previous.addEventListener("click", follow)
      next.addEventListener("click", follow)
      fireEvent.click(next)
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
      fireEvent.click(previous)
      expect(follow).toHaveBeenCalledTimes(2)
      expect(confirm).not.toHaveBeenCalled()
      expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
      expect(screen.getByText("No nodes yet")).toBeInTheDocument()
      fireEvent(window, new Event("records:save"))
      expect(updateRecord).not.toHaveBeenCalled()
      expect(saveRecordDiagram).not.toHaveBeenCalled()
    } finally {
      confirm.mockRestore()
    }
  })

  it("shows saved document and canvas content without edit controls for a shared reader, and rechecks on focus", async () => {
    const shared = { ...openedRecord(), record_can_edit: false, description: "Shared body" }
    jest.mocked(getRecordById).mockResolvedValueOnce({ record: shared, error: null }).mockResolvedValueOnce({ record: null, error: "Unavailable" })
    jest.mocked(getRecordDiagram).mockResolvedValue({ error: null, diagram: { revision: 1, viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [{ id: recordId, kind: "note", title: "Canvas note", content: "Read me", metadata: {}, position: { x: 0, y: 0 } }], edges: [] } })
    render(<RecordDetailPage />)
    expect(await screen.findByText("Shared body")).toBeVisible()
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
    expect(await screen.findByRole("heading", { name: "Canvas note" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "New node" })).toBeNull()
    fireEvent(window, new Event("records:save"))
    expect(updateRecord).not.toHaveBeenCalled()
    expect(saveRecordDiagram).not.toHaveBeenCalled()
    fireEvent.focus(window)
    await waitFor(() => expect(push).toHaveBeenCalledWith("/records"))
    expect(screen.queryByText("Original title")).toBeNull()
  })

  it.each(["document", "canvas"])("keeps unsaved %s edits when sibling navigation is cancelled", async (view) => {
    const currentId = "00000000-0000-4000-8000-000000000100"
    const nextId = "00000000-0000-4000-8000-000000000102"
    const currentHref = openRecordFromView("00000000-0000-4000-8000-000000000200", currentId, [currentId, nextId])
    mockSearchParams = new URLSearchParams(currentHref.split("?")[1])
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false)
    try {
      render(<><div id="record-breadcrumb-actions" /><RecordDetailPage /></>)
      const next = await screen.findByRole("link", { name: "Next record" })
      if (view === "canvas") {
        fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
        fireEvent.click(screen.getByRole("button", { name: "New node" }))
      } else {
        fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Edited title" } })
      }
      expect(fireEvent.click(next)).toBe(false)
      expect(confirm).toHaveBeenCalledWith("Discard your unsaved changes?")
      expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled()
    } finally {
      confirm.mockRestore()
    }
  })

  it("publishes a corrected reporting date to the saved snapshot only after save", async () => {
    render(<RecordDetailPage />)
    fireEvent.change(await screen.findByLabelText("Reporting date", { selector: "input" }), { target: { value: "2025-12-31" } })
    fireEvent.click(screen.getByRole("button", { name: "Toggle insights" }))
    expect(screen.getByText("Saved reporting date: None")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(await screen.findByText("Saved reporting date: 2025-12-31")).toBeInTheDocument()
    expect(updateRecord).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ data: { day: "2025-12-31" } }), "2026-01-01T00:00:00Z")
    expect(saveRecordDiagram).not.toHaveBeenCalled()
  })

  it("keeps the new category label and a newer title draft when a record save returns later", async () => {
    mockCategoryAccess = true
    const opened = openedRecord(), category = opened.category!
    let finish!: (value: Awaited<ReturnType<typeof updateRecord>>) => void
    jest.mocked(updateRecord).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    jest.mocked(changeRecordCategoryProperty).mockResolvedValue({ category: { ...category, updated_at: savedVersion,
      template_fields: [{ ...category.template_fields[0], label: "Due date" }] } })
    render(<RecordDetailPage />)
    const title = await screen.findByRole("textbox", { name: "Title" })
    fireEvent.change(title, { target: { value: "Submitted title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    fireEvent.change(title, { target: { value: "My newer draft" } })
    fireEvent.click(screen.getByRole("button", { name: "Edit category property: Reporting date" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Property name" }), { target: { value: "Due date" } })
    fireEvent.click(screen.getByRole("button", { name: "Save name" }))
    await screen.findByRole("group", { name: "Due date" })
    expect(changeRecordCategoryProperty).toHaveBeenCalledWith(recordId, categoryId, category.updated_at, { kind: "rename", fieldId: "day", label: "Due date" })
    await act(async () => finish({ record: { ...opened, title: "Submitted title", updated_at: savedVersion } }))
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled()
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("My newer draft")
    expect(screen.getByRole("group", { name: "Due date" })).toBeVisible()
    expect(updateRecord).toHaveBeenCalledTimes(1)
  })

  it("mounts the insights panel only when requested", async () => {
    render(<RecordDetailPage />)
    const toggle = await screen.findByRole("button", { name: "Toggle insights" })
    const panel = () => screen.queryByRole("complementary", { name: "Record insights" })
    expect(panel()).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(panel()).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(panel()).not.toBeInTheDocument()
  })

  it("preserves both drafts across switches and saves dirty resources together", async () => {
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")
    expect(screen.getByRole("status")).toHaveTextContent("saved")

    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Edited title" } })
    expect(screen.getByRole("status")).toHaveTextContent("unsaved")
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
    fireEvent.click(screen.getByRole("button", { name: "New node" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Node title" }), { target: { value: "Draft node" } })

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Document" }))
    expect(screen.getByDisplayValue("Edited title")).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
    expect(screen.getByRole("textbox", { name: "Node title" })).toHaveValue("Draft node")

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => {
      expect(updateRecord).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ title: "Edited title" }),
        "2026-01-01T00:00:00Z"
      )
      expect(saveRecordDiagram).toHaveBeenCalledWith(
        expect.objectContaining({
          diagram: expect.objectContaining({ nodes: expect.arrayContaining([
            expect.objectContaining({ title: "Draft node" }),
          ]) }),
        })
      )
    })
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("saved"))
  })

  it("keeps edits made while a save is in flight dirty", async () => {
    let resolveUpdate!: (value: Awaited<ReturnType<typeof updateRecord>>) => void
    jest.mocked(updateRecord).mockReturnValue(new Promise((resolve) => {
      resolveUpdate = resolve
    }))
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")

    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Edited title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(updateRecord).toHaveBeenCalled())
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Newer title" } })

    await act(async () => {
      resolveUpdate({ record: { ...openedRecord(), title: "Edited title", updated_at: savedVersion } })
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled())
    expect(screen.getByDisplayValue("Newer title")).toBeInTheDocument()
  })

  it.each(["text", "description"])("updates the %s field preview only after a successful save", async (type) => {
    jest.useFakeTimers()
    try {
      const record = openedRecord()
      record.data = { Concept: "Original" }
      record.category!.template_fields = [{ ...previewField, type }]
      jest.mocked(getRecordById).mockResolvedValueOnce({ record, error: null })
      jest.mocked(updateRecord).mockResolvedValueOnce({ error: "Save failed" })
      render(<RecordDetailPage />)
      const field = await screen.findByDisplayValue("Original")
      const preview = () => screen.getByRole("img", { name: "AI generated preview for Concept" })
      const originalSrc = preview().getAttribute("src")
      const save = screen.getByRole("button", { name: "Save changes" })

      fireEvent.change(field, { target: { value: "Submitted" } })
      fireEvent.blur(field)
      act(() => { jest.advanceTimersByTime(1500) })
      expect(updateRecord).not.toHaveBeenCalled()
      expect(preview()).toHaveAttribute("src", originalSrc)
      fireEvent.click(save)
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("error"))
      expect(preview()).toHaveAttribute("src", originalSrc)

      let finishSave!: () => void
      jest.mocked(updateRecord).mockReturnValueOnce(new Promise(resolve => {
        finishSave = () => resolve({ record: { ...record, data: { Concept: "Submitted" }, updated_at: savedVersion } })
      }))
      fireEvent.click(save)
      fireEvent.change(field, { target: { value: "Next draft" } })
      expect(preview()).toHaveAttribute("src", originalSrc)
      await act(async () => finishSave())
      const url = new URL(preview().getAttribute("src")!, window.location.origin)
      expect(url.searchParams.get("prompt")).toBe("Illustrate Submitted beside Submitted")
      expect(url.searchParams.get("site_id")).toBe(siteId)
      expect(field).toHaveValue("Next draft")
      expect(save).toBeEnabled()
    } finally {
      jest.useRealTimers()
    }
  })

  it("captures the latest editor content without a debounce window", async () => {
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")

    act(() => {
      mockEditorUpdate?.({ editor: { getHTML: () => "<p>Latest body</p>" } })
    })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

    await waitFor(() => expect(updateRecord).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ description: "Latest body" }),
      "2026-01-01T00:00:00Z"
    ))
  })

  it("saves the latest viewport even before its visual debounce commits", async () => {
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
    fireEvent.wheel(screen.getByTestId("record-diagram-canvas"), { deltaX: -120, deltaY: 40 })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

    await waitFor(() => expect(saveRecordDiagram).toHaveBeenCalledWith(
      expect.objectContaining({
        diagram: expect.objectContaining({
          viewport: { x: 120, y: -40, zoom: 1 },
        }),
      })
    ))
  })

  it("surfaces diagram revision conflicts in the toolbar", async () => {
    jest.mocked(saveRecordDiagram).mockResolvedValue({
      success: false,
      conflict: true,
      error: "Revision conflict",
    })
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Canvas" }))
    fireEvent.click(screen.getByRole("button", { name: "New node" }))
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("conflict"))
  })
  it("uses the returned precise version for the next document save", async () => {
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Edited title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("saved"))
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Newer title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(updateRecord).toHaveBeenLastCalledWith(expect.any(String),
      expect.objectContaining({ title: "Newer title" }), "2026-01-01T00:00:01.123456Z"))
  })
  it("blocks new shares of a local draft until its in-flight save completes", async () => {
    let finish!: () => void
    jest.mocked(updateRecord).mockImplementationOnce(async (_id, changes) => {
      await new Promise<void>(resolve => { finish = resolve })
      return { record: { ...openedRecord(), ...changes, updated_at: savedVersion } }
    })
    render(<RecordDetailPage />)
    const grant = await screen.findByRole('button', { name: 'New share' }); expect(grant).toBeEnabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Unsaved title' } })
    expect(grant).toBeDisabled(); fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateRecord).toHaveBeenCalled()); expect(grant).toBeDisabled()
    await act(async () => finish()); expect(grant).toBeEnabled()
  })
  it("recovers on the same click and displays other saved changes", async () => {
    const opened = openedRecord()
    const remote = { ...opened, title: "Another tab’s title", updated_at: "2026-01-01T00:00:01Z" }
    jest.mocked(getRecordById).mockResolvedValueOnce({ record: opened, error: null }).mockResolvedValueOnce({ record: remote, error: null })
    jest.mocked(updateRecord).mockResolvedValueOnce({ error: "Version changed", conflict: true })
      .mockImplementationOnce(async (_id, changes) => ({ record: { ...remote, ...changes, updated_at: savedVersion } }))
    render(<RecordDetailPage />)
    fireEvent.change(await screen.findByLabelText("Reporting date", { selector: "input" }), { target: { value: "2025-12-31" } })
    fireEvent.click(screen.getByRole("button", { name: "Toggle insights" }))
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(await screen.findByDisplayValue("Another tab’s title")).toBeInTheDocument()
    expect(screen.getByText("Saved reporting date: 2025-12-31")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("saved")
    expect(updateRecord).toHaveBeenCalledTimes(2)
  })

  it("preserves a conflicting draft and blocks saves from both the button and shortcut", async () => {
    const opened = { record: openedRecord(), error: null }
    jest.mocked(getRecordById).mockResolvedValueOnce(opened).mockResolvedValueOnce({ ...opened, record: {
      ...opened.record, title: "Another tab’s title", updated_at: "2026-01-01T00:00:01Z",
    } })
    jest.mocked(updateRecord).mockResolvedValueOnce({ error: "Version changed", conflict: true })
    render(<RecordDetailPage />)
    await screen.findByDisplayValue("Original title")
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Edited title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("conflict"))
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Newer title" } })
    expect(screen.getByDisplayValue("Newer title")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
    fireEvent(window, new Event("records:save"))
    expect(updateRecord).toHaveBeenCalledTimes(1)
  })
})
