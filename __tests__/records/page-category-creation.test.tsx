import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import RecordsPage from "@/app/records/page"
import { createRecord, type RecordCategory, type RecordItem } from "@/app/records/actions"
import { RecordBreadcrumbActions } from "@/app/records/[id]/components/RecordBreadcrumbActions"

const mockRouter = { push: jest.fn() }
const mockSite = { currentSite: { id: "site-a" } }
jest.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => mockSite, useOptionalSite: () => mockSite }))
jest.mock("@/app/context/PermissionContext", () => ({
  useOptionalPermissions: () => ({ siteId: mockSite.currentSite.id, capabilities: { insert: true }, can: () => true }),
}))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key === "addRow" ? "Add Row" : "" }),
}))
jest.mock("@/app/context/LayoutContext", () => ({ useLayout: () => ({ sidebarWidth: 0 }) }))
jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: () => false }))
jest.mock("@/app/hooks/use-auto-collapse-sidebar", () => ({ useAutoCollapseSidebar: () => [false, jest.fn()] }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))

jest.mock("@/app/records/actions", () => ({ createRecord: jest.fn() }))
jest.mock("@/app/records/hooks/useRecordsData", () => ({ useRecordsData: () => mockData }))
jest.mock("@/app/records/hooks/useRecordsBulkActions", () => ({
  useRecordsBulkActions: () => ({ selectedRecords: new Set() }),
}))
jest.mock("@/app/records/hooks/useCategoryMarkdownEditor", () => ({ useCategoryMarkdownEditor: () => ({}) }))
jest.mock("@/app/records/components/CategoryMarkdown", () => ({
  CategoryMarkdownTable: ({ children }: PropsWithChildren) => <>{children}</>,
}))
jest.mock("@/app/records/components/RecordsPageHeader", () => ({ RecordsPageHeader: () => null }))
jest.mock("@/app/records/components/RecordsSidebar", () => ({ RecordsSidebar: () => null }))
jest.mock("@/app/records/components/RecordsToolbar", () => ({ RecordsToolbar: () => null }))
jest.mock("@/app/records/components/RecordsBulkToolbar", () => ({ RecordsBulkToolbar: () => null }))
jest.mock("@/app/records/components/RecordsGraph", () => ({ RecordsGraph: () => null }))
jest.mock("@/app/records/components/RecordsCalendar", () => ({ RecordsCalendar: () => null }))
jest.mock("@/app/records/components/RecordsKanban", () => ({ RecordsKanban: () => null }))
jest.mock("@/app/records/components/RecordsTrashDialog", () => ({ RecordsTrashDialog: () => null }))
jest.mock("@/app/records/components/CategoryTemplateEditor", () => ({ CategoryTemplateEditor: () => null }))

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
const mockData = { categories: [orders, ideas], records: [order, idea], isLoading: false }

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createRecord).mockResolvedValue({ record: { id: "new-row" } })
  window.history.replaceState(null, "", "/records")
})

it("restores the detail breadcrumb's category and creates a row directly in that view", async () => {
  window.history.replaceState(null, "", "/records/idea-a?category=ideas")
  const detail = render(<>
    <ol id={`record-breadcrumb-${idea.id}`} />
    <RecordBreadcrumbActions recordId={idea.id} siteId={idea.site_id} title={idea.title} category={ideas} isSaving={false} />
  </>)
  const back = screen.getByRole<HTMLAnchorElement>("link", { name: "Ideas" })
  expect(back).toHaveAttribute("href", "/records?category=ideas")
  window.history.replaceState(null, "", back.href)
  detail.unmount()
  render(<RecordsPage />)

  const table = within(screen.getByRole("table"))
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
  fireEvent.click(screen.getByRole("button", { name: "Add Row" }))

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