import { fireEvent, render, screen, within } from "@testing-library/react"
import { resolveRelationsForSidebar, type RecordItem } from "@/app/records/actions"
import { RecordsKanban } from "@/app/records/components/RecordsKanban"
import { getTableRecordOrder, groupTableRecords } from "@/app/records/lib/table-record-order"
import { recordGroupingFields } from "@/app/records/lib/record-grouping-fields"

jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key === "status.active" ? "Activo" : key }),
}))

function record(id: string, status: string): RecordItem {
  return { id, status, title: `Record ${id}`, site_id: "site", category_id: "reports", description: null,
    created_at: "2026-06-01T12:00:00Z", updated_at: "2026-06-01T12:00:00Z", data: {}, relations: {} }
}

it('groups by visible template categories without enabling writes or changing detail navigation', () => {
  const records = ['West', 'East', 'West', null].map((region, i) => ({ ...record(String(i), 'draft'), data: { region } }))
  const fields = recordGroupingFields({ id: 'reports', site_id: 'site', name: 'Reports', description: null, icon: null,
    created_at: '', updated_at: '', template_fields: [
      { id: 'r', type: 'select', name: 'region', label: 'Region' }, { id: 'b', type: 'boolean', name: 'paid' },
      { id: 'h', type: 'select', name: 'old', hidden: true }, { id: 'e', type: 'text', name: 'email' },
      { id: 'l', type: 'relation', name: 'owner' },
    ] }, key => key)
  expect(fields.map(f => f.label)).toEqual(['Region', 'paid'])
  expect(fields[0].getValue({ ...records[0], site_id: 'another-site' })).toBeNull()
  const open = jest.fn()
  const { container } = render(<RecordsKanban records={records} groupBy={fields[0]} sortBy="newest" onRecordClick={open}
    onUpdateRecordStatus={jest.fn()} kanbanPagination={{}} totalCounts={{}} onLoadMore={jest.fn()}
    selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} />)
  expect(screen.getByRole('heading', { name: 'West' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'collectionGrouping.missing' })).toBeVisible()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open record: Record 0' }))
  expect(open).toHaveBeenCalledWith('0', ['1', '0', '2', '3'])
  expect(getTableRecordOrder(records, fields[0], 2)).toEqual(['1', '0', '2', '3'])
})

it('can reveal the rest of a local property column without requesting a status page', () => {
  const rows = Array.from({ length: 51 }, (_, i) => record(String(i), 'draft'))
  const remote = jest.fn()
  render(<RecordsKanban records={rows} groupBy={{ value: 'color', label: 'Color', getValue: () => 'Blue' }} sortBy="newest"
    onRecordClick={jest.fn()} onUpdateRecordStatus={jest.fn()} kanbanPagination={{}} totalCounts={{}} onLoadMore={remote}
    selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} />)
  expect(screen.queryByRole('button', { name: 'Open record: Record 50' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'records.kanban.loadMore' }))
  expect(screen.getByRole('button', { name: 'Open record: Record 50' })).toBeVisible()
  expect(remote).not.toHaveBeenCalled()
})

it("renders a legacy null-relations card alongside a linked card without requesting nonexistent links", async () => {
  const legacy = record("legacy", "draft")
  const linked = record("linked", "draft")
  const category = { id: "reports", site_id: "site", name: "Reports", description: null, icon: null,
    created_at: legacy.created_at, updated_at: legacy.updated_at, template_fields: [
      { id: "project", name: "project", type: "relation", relationTarget: "record_category", relationCardinality: "many" as const },
    ] }
  // The list reader can return raw legacy database rows with a null JSON column.
  Object.assign(legacy, { relations: null, category })
  Object.assign(linked, { relations: { project: ["example"] }, category })
  jest.mocked(resolveRelationsForSidebar).mockClear().mockResolvedValue({ "record_category:example": "Example project" })
  render(<RecordsKanban records={[legacy, linked]} sortBy="newest" onRecordClick={jest.fn()} onUpdateRecordStatus={jest.fn()}
    kanbanPagination={{}} totalCounts={{}} onLoadMore={jest.fn()} selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} />)
  expect(screen.getByRole("button", { name: "Open record: Record legacy" })).toBeVisible()
  expect(screen.getByRole("button", { name: "Open record: Record linked" })).toBeVisible()
  expect(await screen.findByText("Example project")).toBeVisible()
  expect(resolveRelationsForSidebar).toHaveBeenCalledTimes(1)
})

it("renders records with active and other stored statuses, preserving column order in navigation", () => {
  const records = [record("a", "active"), record("b", "in review"), record("c", "published"), record("d", ""), record("e", "constructor")]
  const category = "A very long category name for quarterly investor reports"
  records[0].category = { id: "reports", site_id: "site", name: ` ${category} `, template_fields: [],
    description: null, icon: null, created_at: records[0].created_at, updated_at: records[0].updated_at }
  const onOpen = jest.fn()
  render(<RecordsKanban records={records} sortBy="newest" onRecordClick={onOpen} onUpdateRecordStatus={jest.fn()}
    kanbanPagination={{}} totalCounts={{}} onLoadMore={jest.fn()} selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} />)
  expect(screen.getByRole("heading", { name: "Activo" })).toBeInTheDocument()
  expect(screen.getByRole("heading", { name: "In review" })).toBeInTheDocument()
  for (const item of records) expect(screen.getByText(item.title)).toBeInTheDocument()
  expect(screen.getByTitle(category)).toContainElement(screen.getByText(category))
  expect(screen.getByText(category)).toHaveClass("truncate")
  fireEvent.click(screen.getByRole("button", { name: "Open record: Record a" }))
  expect(onOpen).toHaveBeenCalledWith("a", ["d", "c", "a", "e", "b"])
  const { groupedRecords, groupKeys } = groupTableRecords(records, "status")
  expect(groupKeys).toEqual(["draft", "published", "active", "constructor", "in review"])
  expect(groupedRecords.active).toEqual([records[0]])
})

it("groups member avatars on the card and avoids repeating its Kanban column owner", async () => {
  jest.mocked(resolveRelationsForSidebar).mockResolvedValue({ "team_member:alex": "Alex", "team_member:pat": "Pat" })
  const item = record("assigned", "draft")
  item.category = { id: "reports", site_id: "site", name: "Reports", description: null, icon: null,
    created_at: item.created_at, updated_at: item.updated_at, template_fields: ["owner", "reviewer", "backup"].map(name => ({
      id: name, name, type: "relation", relationTarget: "team_member",
    })) }
  item.relations = { owner: "alex", reviewer: "pat", backup: "pat" }
  const props = { records: [item], sortBy: "newest" as const, onRecordClick: jest.fn(), onUpdateRecordStatus: jest.fn(),
    kanbanPagination: {}, totalCounts: {}, onLoadMore: jest.fn(), selectedRecords: new Set<string>(), onToggleRecordSelection: jest.fn() }
  const view = render(<RecordsKanban {...props} />)
  expect(screen.getByRole("heading", { name: "Activo" })).toBeInTheDocument()
  const stack = screen.getByRole("group", { name: "Linked team members" })
  expect(await within(stack).findByRole("img", { name: "Alex" })).toBeInTheDocument()
  expect(within(stack).getAllByRole("img", { name: "Pat" })).toHaveLength(1)
  expect(resolveRelationsForSidebar).toHaveBeenLastCalledWith([{ target: "team_member", ids: ["alex", "pat"] }], "site")
  view.rerender(<RecordsKanban {...props} groupBy="team_member" />)
  expect(screen.getByRole("heading", { name: "Alex" })).toBeInTheDocument()
  const groupedStack = screen.getByRole("group", { name: "Linked team members" })
  expect(within(groupedStack).queryByRole("img", { name: "Alex" })).not.toBeInTheDocument()
  expect(within(groupedStack).getByRole("img", { name: "Pat" })).toBeInTheDocument()
})

it("lists multi-owner records in each team group without duplicating document navigation", async () => {
  const item = record("shared", "draft")
  item.category = { id: "reports", site_id: "site", name: "Reports", description: null, icon: null,
    created_at: item.created_at, updated_at: item.updated_at, template_fields: [{ id: "owners", name: "Owners", type: "relation",
      relationTarget: "team_member", relationCardinality: "many" }, { id: "companies", name: "Companies", type: "relation",
      relationTarget: "company", relationCardinality: "many" }] }
  item.relations = { Owners: ["alex", "pat"], Companies: ["a", "b"] }
  const open = jest.fn()
  const names: Record<string, string> = { alex: "Alex", pat: "Pat", a: "A", b: "B" }
  jest.mocked(resolveRelationsForSidebar).mockClear().mockImplementation(async requests =>
    Object.fromEntries(requests.flatMap(request => request.ids.map(id => [`${request.target}:${id}`, names[id]]))))
  render(<RecordsKanban records={[item]} groupBy="team_member" sortBy="newest" onRecordClick={open} onUpdateRecordStatus={jest.fn()}
    kanbanPagination={{}} totalCounts={{}} onLoadMore={jest.fn()} selectedRecords={new Set()} onToggleRecordSelection={jest.fn()} />)
  expect(await screen.findByRole("heading", { name: "Pat" })).toBeInTheDocument()
  expect(screen.getByRole("heading", { name: "Alex" })).toBeInTheDocument()
  const cards = screen.getAllByRole("button", { name: "Open record: Record shared" })
  expect(cards).toHaveLength(2)
  expect(screen.getAllByText("A, B")).toHaveLength(2)
  expect(resolveRelationsForSidebar).toHaveBeenCalledTimes(2) // One badge batch, one member batch, not one per card copy.
  fireEvent.click(cards[1])
  expect(open).toHaveBeenCalledWith(item.id, [item.id])
  expect(groupTableRecords([item], "team_member").groupKeys).toEqual(["alex", "pat"])
})