import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { AuthContext, type AuthContextValue } from "@/app/components/auth/auth-context"
import { WorkspaceStartupBoundary, WorkspaceStartupContent } from "@/app/workspace-preview/WorkspaceStartupBoundary"
import RecordsPage from "@/app/records/page"
import { createRecord, createRecordCategory, getRecordCategories, getRecords, updateRecordCategory, type RecordCategory, type RecordItem } from "@/app/records/actions"
import { RecordBreadcrumbActions } from "@/app/records/[id]/components/RecordBreadcrumbActions"
import { getDemoRecords } from "@/lib/demo-data/records"

const mockRouter = { push: jest.fn() }
let mockMobile = false
const mockSite = { currentSite: { id: "site-a", settings_read_status: "loaded" }, requestScope: { actorId: "actor", siteId: "site-a" } }
const mockPermissions = { siteId: "site-a", capabilities: { insert: true, update: true }, capabilitiesPending: false }
const mockTranslations: Record<string, string> = { addRow: "Add Row" }
jest.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => mockSite, useOptionalSite: () => mockSite }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ screenScopeStatus: "ready", isReady: true, canAccessNavKey: () => true }) }))
jest.mock("@/app/context/PermissionContext", () => ({
  useOptionalPermissions: () => ({ ...mockPermissions, can: (command: "insert" | "update") => mockPermissions.capabilities[command] ?? true }),
}))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => mockTranslations[key] ?? "" }),
}))
jest.mock("@/app/context/LayoutContext", () => ({ useLayout: () => ({ sidebarWidth: 0 }) }))
jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: () => mockMobile }))
jest.mock("@/app/hooks/use-auto-collapse-sidebar", () => ({ useAutoCollapseSidebar: () => [false, jest.fn()] }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))

jest.mock("@/app/records/actions", () => ({
  getRecordCategories: jest.fn(), getRecords: jest.fn(), createRecord: jest.fn(),
  createRecordCategory: jest.fn(), updateRecordCategory: jest.fn(), resolveRelationsForSidebar: jest.fn().mockResolvedValue({}),
}))
jest.mock("@/app/records/hooks/useRecordsBulkActions", () => ({
  useRecordsBulkActions: () => ({ selectedRecords: new Set(), setSelectedRecords: jest.fn() }),
}))
jest.mock("react-markdown", () => ({ __esModule: true, default: ({ children }: PropsWithChildren) => <>{children}</> }))
jest.mock("remark-gfm", () => ({ __esModule: true, default: jest.fn() }))
jest.mock("@/app/records/components/CategoryHeaderChrome", () => ({ CategoryHeaderChrome: () => <div role="group" aria-label="Page actions" /> }))
jest.mock("@/app/records/components/RecordsPageHeader", () => ({ RecordsPageHeader: ({ children }: PropsWithChildren) => <>{children}</> }))
jest.mock("@/app/records/components/RecordsToolbar", () => ({ RecordsToolbar: ({ searchQuery, onSearchChange }: {
  searchQuery: string; onSearchChange: (value: string) => void
}) => <input aria-label="Search records" value={searchQuery} onChange={e => onSearchChange(e.target.value)} /> }))
jest.mock("@/app/records/components/RecordsBulkToolbar", () => ({ RecordsBulkToolbar: () => null }))
jest.mock("@/app/records/components/RecordsGraph", () => ({ RecordsGraph: () => null }))
jest.mock("@/app/records/components/RecordsCalendar", () => ({ RecordsCalendar: () => null }))
jest.mock("@/app/records/components/RecordsKanban", () => ({ RecordsKanban: () => null }))
jest.mock("@/app/records/components/RecordsTrashDialog", () => ({ RecordsTrashDialog: () => null }))
jest.mock("@/app/records/components/CategoryTemplateEditor", () => ({
  CategoryTemplateEditor: ({ initialFieldId }: { initialFieldId?: string }) => <div role="dialog">Property settings: {initialFieldId}</div>,
}))

const orders: RecordCategory = {
  id: "orders", name: "Orders", site_id: mockSite.currentSite.id, template_fields: [],
  description: null, icon: null, created_at: "2026-06-12", updated_at: "2026-06-12",
}
const ideas: RecordCategory = { ...orders, id: "ideas", name: "Ideas" }
const order: RecordItem = {
  id: "order-a", title: "First order", site_id: orders.site_id, category_id: orders.id, status: "draft",
  description: null, data: {}, relations: {}, created_at: orders.created_at, updated_at: orders.updated_at,
}
const idea: RecordItem = { ...order, id: "idea-a", title: "First idea", category_id: ideas.id }
const mockData = { categories: [orders, ideas], records: [order, idea] }

beforeEach(() => {
  jest.clearAllMocks()
  mockMobile = false
  mockSite.currentSite.id = orders.site_id
  mockPermissions.siteId = orders.site_id
  mockPermissions.capabilities = { insert: true, update: true }
  mockPermissions.capabilitiesPending = false
  delete mockTranslations["records.untitled"]
  jest.mocked(getRecordCategories).mockImplementation(async () => ({ categories: mockData.categories, error: null }))
  jest.mocked(getRecords).mockImplementation(async () => ({ records: mockData.records, error: null }))
  jest.mocked(createRecord).mockResolvedValue({ record: { id: "new-row" } })
  window.history.replaceState(null, "", "/records")
})

it.each([false, true])("lists Shared with me below All Records, not in the toolbar (mobile: %s)", async mobile => {
  mockMobile = mobile
  render(<RecordsPage />)
  await screen.findByText(idea.title)
  if (mobile) {
    expect(screen.queryByRole("link", { name: "Shared with me" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Collections" }))
  }
  const shared = screen.getByRole("link", { name: "Shared with me" })
  expect(shared).toHaveAttribute("href", "/records/shared")
  const all = screen.getByRole("button", { name: "All Records" })
  const viewport = all.closest<HTMLElement>("[data-radix-scroll-area-viewport]")!
  expect(viewport).toContainElement(shared)
  expect(all.compareDocumentPosition(shared)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(shared.compareDocumentPosition(within(viewport).getByRole("button", { name: "Orders" }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  if (mobile) {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Orders" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(window.location.search).toBe("?category=orders")
  }
})

it("omits the shared collection in demo workspaces", async () => {
  mockSite.currentSite.id = "demo-saas-en-123"
  render(<RecordsPage />)
  await screen.findByRole("table")
  expect(screen.queryByRole("link", { name: "Shared with me" })).toBeNull()
})

it("keeps the category tree and its scroll position while switching collections and returning to All Records", async () => {
  jest.mocked(getRecordCategories).mockResolvedValue({ error: null, categories: [orders, ideas,
    { ...ideas, id: "archive", name: "Archive" }, { ...ideas, id: "notes", name: "Notes", parent_category_id: "archive" }] })
  const workspace = () => <AuthContext.Provider value={{ user: { id: "actor" }, isLoading: false } as AuthContextValue}>
    <WorkspaceStartupBoundary pathname="/records" search={window.location.search.slice(1)}>
      <WorkspaceStartupContent><RecordsPage /></WorkspaceStartupContent>
    </WorkspaceStartupBoundary>
  </AuthContext.Provider>
  const view = render(workspace())
  const all = screen.getByRole("button", { name: "All Records" })
  const toggle = await screen.findByRole("button", { name: "Toggle subcategories for Archive" })
  fireEvent.click(toggle)
  const viewport = all.closest<HTMLElement>("[data-radix-scroll-area-viewport]")!
  viewport.scrollTop = 120

  for (const [label, query] of [["Orders", "?category=orders"], ["Ideas", "?category=ideas"], ["All Records", ""]]) {
    fireEvent.click(within(viewport).getByRole("button", { name: label }))
    expect(window.location.search).toBe(query)
    // Propagate the native history change as the App Router does, including pending list reads.
    await act(async () => view.rerender(workspace()))
    expect(getRecordCategories).toHaveBeenCalledTimes(1)
    const table = within(screen.getByRole("table"))
    expect(!!table.queryByText(order.title)).toBe(label !== "Ideas")
    expect(!!table.queryByText(idea.title)).toBe(label !== "Orders")
    expect(screen.getByRole("button", { name: "All Records" })).toBe(all)
    expect(viewport.scrollTop).toBe(120)
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("button", { name: "Notes" })).toBeNull()
    expect(getRecords).toHaveBeenCalledTimes(1)
  }
})

it.each([true, false])("opens linked property settings only for an editable category (update: %s)", async canUpdate => {
  mockPermissions.capabilities.update = canUpdate
  const previous = mockData.categories
  mockData.categories = [{ ...ideas, template_fields: [{ id: "topic", name: "topic", type: "text" }] }]
  window.history.replaceState(null, "", "/records?category=ideas&property=topic")
  try {
    render(<RecordsPage />)
    await screen.findByRole("heading", { level: 1, name: ideas.name })
    if (canUpdate) {
      expect(screen.getByRole("dialog")).toHaveTextContent("Property settings: topic")
      expect(window.location.search).toBe("?category=ideas")
    } else expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  } finally { mockData.categories = previous }
})

it("restores the detail breadcrumb's category and creates a row directly in that view", async () => {
  window.history.replaceState(null, "", "/records/idea-a?category=ideas")
  const detail = render(<>
    <ol id={`record-breadcrumb-${idea.id}`} />
    <RecordBreadcrumbActions recordId={idea.id} siteId={idea.site_id} category={ideas} isSaving={false} />
  </>)
  const back = screen.getByRole<HTMLAnchorElement>("link", { name: "Ideas" })
  expect(back).toHaveAttribute("href", "/records?category=ideas")
  window.history.replaceState(null, "", back.href)
  detail.unmount()
  render(<RecordsPage />)

  const table = within(await screen.findByRole("table"))
  expect(table.getByText(idea.title)).toBeVisible()
  expect(table.queryByText(order.title)).not.toBeInTheDocument()
  fireEvent.click(table.getByRole("button", { name: "Add Row" }))

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(createRecord).toHaveBeenCalledTimes(1)
  expect(createRecord).toHaveBeenCalledWith({ site_id: idea.site_id, category_id: ideas.id, title: "Untitled Record" })
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/records/new-row?category=ideas"))
})

it("waits for a category choice in All records and opens the new row without a category filter", async () => {
  render(<RecordsPage />)
  fireEvent.click(await screen.findByRole("button", { name: "Add Row" }))

  const picker = within(screen.getByRole("dialog", { name: "Select Category" }))
  expect(createRecord).not.toHaveBeenCalled()
  expect(mockRouter.push).not.toHaveBeenCalled()
  const category = picker.getByRole("combobox")
  expect(category).toHaveTextContent(orders.name)
  fireEvent.keyDown(category, { key: "i" })
  expect(category).toHaveTextContent(ideas.name)
  fireEvent.click(picker.getByRole("button", { name: "Create" }))

  expect(createRecord).toHaveBeenCalledTimes(1)
  expect(createRecord).toHaveBeenCalledWith({ site_id: idea.site_id, category_id: ideas.id, title: "Untitled Record" })
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/records/new-row"))
})

it("lists only immediate subpages in sidebar order and omits the parent's empty table and card", async () => {
  const later = { ...orders, parent_category_id: ideas.id, sidebar_position: 2 }
  const first = { ...later, id: "first", name: "Summary", sidebar_position: 0 }
  const deep = { ...first, id: "deep", parent_category_id: orders.id, name: "Nested" }
  const previous = { ...mockData }
  mockData.categories = [ideas, later, first, deep, { ...first, id: "foreign", site_id: "other", name: "Private" }]
  mockData.records = [order]
  try {
    window.history.replaceState(null, "", "/records?category=ideas&sort=oldest")
    const view = render(<RecordsPage />)
    expect(await screen.findByRole("heading", { level: 1, name: "Ideas" })).toBeVisible()
    const pages = within(screen.getByRole("navigation", { name: "Pages" }))
    const heading = screen.getByRole("heading", { level: 1, name: "Ideas" })
    const notes = screen.getByRole("region", { name: "Category notes" })
    expect(screen.getByRole("group", { name: "Page actions" }).compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(heading.compareDocumentPosition(notes)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(notes.compareDocumentPosition(screen.getByRole("navigation", { name: "Pages" }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(pages.getAllByRole("link").map(link => link.textContent)).toEqual(["Summary", "Orders"])
    expect(screen.queryByRole("table")).toBeNull()
    expect(view.container.querySelector("[data-empty-state]")).toBeNull()
    const childLink = pages.getByRole<HTMLAnchorElement>("link", { name: "Orders" })
    expect(childLink).toHaveAttribute("href", "/records?category=orders&sort=oldest")
    act(() => { window.dispatchEvent(new Event("records:create")) })
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/records/new-row?category=ideas"))
    expect(createRecord).toHaveBeenCalledWith(expect.objectContaining({ category_id: "ideas" }))
    const scroll = screen.getByRole("region", { name: "Records" })
    scroll.scrollTop = 320
    window.history.pushState(null, "", childLink.href)
    view.rerender(<RecordsPage />)
    expect(screen.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible()
    expect(screen.getByRole("link", { name: "Nested" })).toBeVisible()
    expect(within(screen.getByRole("table")).getByText(order.title)).toBeVisible()
    expect(scroll.scrollTop).toBe(0)
    expect(screen.getByRole("region", { name: "Category notes" }).compareDocumentPosition(screen.getByRole("table"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  } finally { Object.assign(mockData, previous) }
})

it("hides a filtered category's table without an empty card, and clears the filter without leaving it", async () => {
  window.history.replaceState(null, "", "/records?category=orders")
  const view = render(<RecordsPage />)
  await screen.findByRole("heading", { level: 1, name: orders.name })
  expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull()
  fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "no such title" } })
  expect(screen.queryByRole("table")).toBeNull()
  expect(view.container.querySelector("[data-empty-state]")).toBeNull()
  expect(screen.getByRole("status")).toHaveTextContent("No matching records")
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
  expect(window.location.search).toBe("?category=orders")
  expect(within(screen.getByRole("table")).getByText(order.title)).toBeVisible()
})

async function renderCategory(category: Pick<RecordCategory, "id" | "name"> = ideas) {
  window.history.replaceState(null, "", `/records?category=${category.id}`)
  const view = render(<RecordsPage />)
  await screen.findByRole("heading", { level: 1, name: category.name })
  return view
}

async function openBlockMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Insert block" }), { key: "ArrowDown" })
  return within(await screen.findByRole("menu"))
}

async function nameNewPage() {
  const menu = await openBlockMenu()
  fireEvent.click(menu.getByRole("menuitem", { name: "New page" }))
  return within(await screen.findByRole("dialog", { name: "New page" }))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function editNotes(text: string) {
  const field = () => screen.getByRole("textbox", { name: "Category notes (Markdown)" })
  fireEvent.click(field())
  expect(field()).toHaveAttribute("contenteditable", "true")
  fireEvent.paste(field(), { clipboardData: { getData: (type: string) => type === "text/plain" ? text : "", files: [] } })
  expect(field()).toHaveTextContent(text)
  return field()
}

describe("category block insertion", () => {
  it("offers entry and page blocks; New entry opens a localized untitled record in this category", async () => {
    mockTranslations["records.untitled"] = "Untitled draft"
    await renderCategory()
    const menu = await openBlockMenu()
    expect(menu.getAllByRole("menuitem")).toHaveLength(2)
    expect(menu.getByRole("menuitem", { name: "New page" })).toBeVisible()
    expect(createRecord).not.toHaveBeenCalled()
    fireEvent.click(menu.getByRole("menuitem", { name: "New entry" }))

    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(`/records/new-row?category=${ideas.id}`))
    expect(createRecord).toHaveBeenCalledTimes(1)
    expect(createRecord).toHaveBeenCalledWith({ site_id: ideas.site_id, category_id: ideas.id, title: "Untitled draft" })
    expect(createRecordCategory).not.toHaveBeenCalled()
    expect(updateRecordCategory).not.toHaveBeenCalled()
  })

  it("creates a named child only after confirmation and lists it under the still-open parent after refresh", async () => {
    const child = { ...ideas, id: "research", name: "Customer research", parent_category_id: ideas.id }
    const creation = deferred<Awaited<ReturnType<typeof createRecordCategory>>>()
    jest.mocked(createRecordCategory).mockReturnValueOnce(creation.promise)
    await renderCategory()
    const dialog = await nameNewPage()
    const title = dialog.getByRole("textbox", { name: "Page title" })
    const confirm = dialog.getByRole("button", { name: "Create page" })
    fireEvent.change(title, { target: { value: "  " } })
    expect(confirm).toBeDisabled()
    fireEvent.change(title, { target: { value: `  ${child.name}  ` } })
    expect(createRecordCategory).not.toHaveBeenCalled()
    jest.mocked(getRecordCategories).mockClear()
    fireEvent.click(confirm)
    expect(createRecordCategory).toHaveBeenCalledTimes(1)
    expect(createRecordCategory).toHaveBeenCalledWith({ site_id: ideas.site_id, parent_category_id: ideas.id, name: child.name })
    expect(getRecordCategories).not.toHaveBeenCalled()

    jest.mocked(getRecordCategories).mockResolvedValueOnce({ categories: [orders, ideas, child], error: null })
    await act(async () => { creation.resolve({ category: child }) })
    const pages = within(await screen.findByRole("navigation", { name: "Pages" }))
    expect(pages.getByRole("link", { name: child.name })).toHaveAttribute("href", `/records?category=${child.id}`)
    expect(getRecordCategories).toHaveBeenCalledWith(ideas.site_id)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: ideas.name })).toBeVisible()
    expect(window.location.search).toBe(`?category=${ideas.id}`)
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(createRecord).not.toHaveBeenCalled()
  })

  it("cancels naming a page without creating anything", async () => {
    await renderCategory()
    const dialog = await nameNewPage()
    fireEvent.change(dialog.getByRole("textbox", { name: "Page title" }), { target: { value: "Discard this" } })
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: ideas.name })).toBeVisible()
    expect(createRecordCategory).not.toHaveBeenCalled()
    expect(createRecord).not.toHaveBeenCalled()
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  it("has no category block menu in All Records", async () => {
    render(<RecordsPage />)
    await screen.findByText(idea.title)
    expect(screen.queryByRole("button", { name: "Insert block" })).not.toBeInTheDocument()
  })

  it.each(["insert denied", "other site's permissions", "pending capabilities", "demo workspace"])(
    "hides insertion for an otherwise loaded category: %s", async scope => {
      let category = ideas
      if (scope === "demo workspace") {
        const siteId = "demo-saas-en-123"
        mockSite.currentSite.id = mockPermissions.siteId = siteId
        category = getDemoRecords(siteId).categories[0]
      } else if (scope === "insert denied") mockPermissions.capabilities.insert = false
      else if (scope === "other site's permissions") mockPermissions.siteId = "site-b"
      else mockPermissions.capabilitiesPending = true
      await renderCategory(category)
      expect(screen.queryByRole("button", { name: "Insert block" })).not.toBeInTheDocument()
    },
  )

  it("does not navigate to an entry that finished creating after switching categories", async () => {
    const creation = deferred<Awaited<ReturnType<typeof createRecord>>>()
    jest.mocked(createRecord).mockReturnValueOnce(creation.promise)
    const view = await renderCategory()
    const menu = await openBlockMenu()
    fireEvent.click(menu.getByRole("menuitem", { name: "New entry" }))
    expect(createRecord).toHaveBeenCalledWith(expect.objectContaining({ site_id: ideas.site_id, category_id: ideas.id }))
    window.history.pushState(null, "", `/records?category=${orders.id}`)
    view.rerender(<RecordsPage />)
    expect(screen.getByRole("heading", { level: 1, name: orders.name })).toBeVisible()
    await act(async () => { creation.resolve({ record: { ...idea, id: "late-id" } }) })
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(window.location.search).toBe(`?category=${orders.id}`)
  })

  it("waits for dirty notes to save before creating an entry from the editor's slash menu", async () => {
    const save = deferred<Awaited<ReturnType<typeof updateRecordCategory>>>()
    jest.mocked(updateRecordCategory).mockReturnValueOnce(save.promise)
    await renderCategory()
    const draft = "Keep these planning notes"
    const editor = editNotes(draft)
    fireEvent.keyDown(editor, { key: "Enter", keyCode: 13 })
    fireEvent.keyDown(editor, { key: "/" })
    const entry = await screen.findByRole("menuitem", { name: "New entry" })
    expect(updateRecordCategory).not.toHaveBeenCalled()
    fireEvent.click(entry)
    expect(updateRecordCategory).toHaveBeenCalledTimes(1)
    expect(updateRecordCategory).toHaveBeenCalledWith(ideas.id, { content_markdown: draft }, ideas.updated_at)
    expect(createRecord).not.toHaveBeenCalled()
    expect(mockRouter.push).not.toHaveBeenCalled()

    const updated = { ...ideas, content_markdown: draft }
    jest.mocked(getRecordCategories).mockResolvedValueOnce({ categories: [orders, updated], error: null })
    await act(async () => { save.resolve({ category: updated }) })
    expect(createRecord).toHaveBeenCalledTimes(1)
    expect(mockRouter.push).toHaveBeenCalledWith(`/records/new-row?category=${ideas.id}`)
  })

  it.each(["New entry", "New page"])("keeps the draft and blocks %s when saving notes fails", async choice => {
    jest.mocked(updateRecordCategory).mockResolvedValueOnce({ error: "Could not save these notes" })
    await renderCategory()
    const draft = "My unsaved draft"
    editNotes(draft)
    const menu = await openBlockMenu()
    fireEvent.click(menu.getByRole("menuitem", { name: choice }))
    expect(await screen.findByText("Could not save these notes")).toBeVisible()
    expect(screen.getByRole("textbox", { name: "Category notes (Markdown)" })).toHaveTextContent(draft)
    expect(updateRecordCategory).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("dialog", { name: "New page" })).not.toBeInTheDocument()
    expect(createRecord).not.toHaveBeenCalled()
    expect(createRecordCategory).not.toHaveBeenCalled()
    expect(mockRouter.push).not.toHaveBeenCalled()
  })
})