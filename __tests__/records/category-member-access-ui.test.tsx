import "@testing-library/jest-dom"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import { CategoryHeaderChrome } from "@/app/records/components/CategoryHeaderChrome"
import { listCategoryAccessMembers, setCategoryMemberAccess, type CategoryAccessMember } from "@/app/records/lib/category-member-access"

jest.mock("@/app/context/WorkspaceAccessSnapshot", () => ({ useWorkspaceAccessSnapshot: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => mockSite }))
jest.mock("@/app/records/lib/category-member-access", () => ({ listCategoryAccessMembers: jest.fn(), setCategoryMemberAccess: jest.fn() }))
jest.mock("@/app/records/category-presentation-actions", () => ({ getRecordCategoryComments: jest.fn(), addRecordCategoryComment: jest.fn() }))
const list = jest.mocked(listCategoryAccessMembers)
const set = jest.mocked(setCategoryMemberAccess)
const snapshot = jest.mocked(useWorkspaceAccessSnapshot)
const category = { id: "f58cab67-11fd-485e-9af9-fbf6a81bbbb5", site_id: "db51dc68-7d42-4508-bbee-b7b3dd7ee683",
  name: "Invoices", description: null, template_fields: [], icon: null, cover_preset: null, system_key: null as string | null,
  deleted_at: null as string | null, created_at: "2026-12-01", updated_at: "2026-12-01" }
const manager = { actor: "alice", siteId: category.site_id, retry: jest.fn(), read: {
  status: "ready" as const, role: "owner" as const, locationRestricted: false, blockedScreens: [],
} }
const selectedSite = { currentSite: { id: category.site_id }, isLoading: false, error: null as Error | null, workspaceAccessLost: false }
let mockSite = selectedSite
const header = (changes: Partial<typeof category> = {}, canEdit = true, grantsDisabled = false) =>
  <CategoryHeaderChrome category={{ ...category, ...changes }} canEdit={canEdit} grantsDisabled={grantsDisabled} onSave={jest.fn()} />
const ada: CategoryAccessMember = { member_id: "member-a", binding: "incarnation-a", acl_revision: 2, display_name: "Ada",
  explicit_access: false, inherited_access: false, can_grant: true }
const sam = { ...ada, member_id: "member-s", display_name: "Sam", inherited_access: true }
const kim = { ...ada, member_id: "member-k", display_name: "Kim", can_grant: false }
const sky = { ...sam, member_id: "member-x", binding: "incarnation-x", acl_revision: 6, display_name: "Sky", explicit_access: true, can_grant: false }
const inherited = "Shared through a parent category"
const button = (name: string) => screen.getByRole("button", { name })
const open = () => fireEvent.click(button("Share category"))
const row = (name: string) => within(screen.getByText(name, { selector: "p" }).closest("li")!)
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
beforeEach(() => { list.mockReset(); set.mockReset(); snapshot.mockReturnValue(manager); mockSite = selectedSite })

it("places Share category immediately after Add comment without preloading a roster", () => {
  const ui = render(header(), { wrapper: LocalizationProvider })
  expect(button("Add comment").nextElementSibling).toBe(button("Share category"))
  snapshot.mockReturnValue({ ...manager, read: { ...manager.read, role: "admin" } })
  ui.rerender(header())
  expect(button("Share category")).toBeVisible()
  for (const scope of [null, { ...manager, actor: undefined }, { ...manager, siteId: "elsewhere" }, { ...manager, read: undefined },
    { ...manager, read: { status: "unavailable" } }, { ...manager, read: { status: "denied" } },
    { ...manager, read: { ...manager.read, status: "legacy" } }, { ...manager, read: { ...manager.read, role: "collaborator" } },
    { ...manager, read: { ...manager.read, locationRestricted: true } }, { ...manager, read: { ...manager.read, blockedScreens: ["records"] } },
  ] satisfies ReturnType<typeof useWorkspaceAccessSnapshot>[]) {
    snapshot.mockReturnValue(scope); ui.rerender(header())
    expect(screen.queryByRole("button", { name: "Share category" })).not.toBeInTheDocument()
  }
  snapshot.mockReturnValue(manager)
  for (const invalid of [{ currentSite: { id: "another" } }, { workspaceAccessLost: true }, { isLoading: true }, { error: new Error("offline") }]) {
    mockSite = { ...selectedSite, ...invalid }; ui.rerender(header())
    expect(screen.queryByRole("button", { name: "Share category" })).not.toBeInTheDocument()
  }
  expect(list).not.toHaveBeenCalled()
})

it("never offers sharing for read-only, system, retired, demo or unverified categories", () => {
  const ui = render(header({}, false), { wrapper: LocalizationProvider })
  expect(screen.queryByRole("button", { name: "Share category" })).not.toBeInTheDocument()
  for (const changes of [{ system_key: "feedback" }, { system_key: undefined }, { deleted_at: "2026-12-01" }, { deleted_at: undefined }, { site_id: "demo-acme" }]) {
    ui.rerender(header(changes))
    expect(screen.queryByRole("button", { name: "Share category" })).not.toBeInTheDocument()
  }
  expect(list).not.toHaveBeenCalled()
})

it.each([
  ["en", "Share category", /read-only text previews.*category and its subcategories.*notes and records.*added here later.*Attachments are not shared/i],
  ["es", "Compartir categoría", /solo lectura.*subcategorías.*notas y registros.*más adelante.*archivos adjuntos no se comparten/i],
  ["de", "Kategorie teilen", /Unterkategorien.*Notizen.*Datensätzen.*später.*Anhänge/],
  ["fr", "Partager la catégorie", /lecture seule.*sous-catégories.*notes.*fiches.*par la suite.*pièces jointes/],
  ["ja", "カテゴリーを共有", /サブカテゴリー.*ノートとレコード.*閲覧専用.*後から.*添付ファイル/],
] as const)("explains the category share in %s and restores keyboard focus", async (locale, title, description) => {
  list.mockResolvedValue([])
  render(<LocalizationProvider preferredLocale={locale}>{header()}</LocalizationProvider>)
  const trigger = button(title)
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog")
  act(() => trigger.focus())
  fireEvent.click(trigger)
  const dialog = screen.getByRole("dialog", { name: title })
  expect(dialog).toHaveAccessibleDescription(description)
  await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent("…"))
  fireEvent.keyDown(dialog, { key: "Escape" })
  await waitFor(() => expect(trigger).toHaveFocus())
})

it("explains member eligibility in Spanish and reloads an empty roster without granting access", async () => {
  list.mockResolvedValueOnce([]).mockResolvedValueOnce([ada])
  render(<LocalizationProvider preferredLocale="es">{header()}</LocalizationProvider>)
  fireEvent.click(button("Compartir categoría"))
  expect(await screen.findByText(/estén activos y tengan acceso a Records/)).toBeVisible()
  fireEvent.click(button("Volver a cargar los miembros"))
  expect(await screen.findByRole("button", { name: "Permitir la consulta Ada" })).toBeEnabled()
  expect(list).toHaveBeenCalledTimes(2)
  expect(set).not.toHaveBeenCalled()
})

it("re-reads both sources after a versioned change; removing a direct share leaves ancestor access intact", async () => {
  const pending = deferred<void>()
  const refresh = deferred<CategoryAccessMember[]>()
  const saved = { ...ada, explicit_access: true, acl_revision: 3 }
  list.mockResolvedValueOnce([ada, sam, sky, kim]).mockReturnValueOnce(refresh.promise).mockResolvedValueOnce([saved, sam, { ...sky, explicit_access: false }, kim])
  set.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
  const ui = render(header(), { wrapper: LocalizationProvider })
  open()
  const add = await screen.findByRole("button", { name: "Grant view access Ada" })
  expect(row("Sam").getByText(inherited)).toBeVisible()
  expect(row("Sam").queryByRole("button")).not.toBeInTheDocument()
  expect(row("Kim").queryByRole("button")).not.toBeInTheDocument()
  expect(row("Sky").getByText(inherited)).toBeVisible()
  expect(row("Sky").getByText("Shared directly")).toBeVisible()
  ui.rerender(header({}, true, true))
  expect(screen.getByText(/save your changes or reload/i)).toBeVisible()
  expect(add).toBeDisabled()
  expect(button("Remove direct share Sky")).toBeEnabled()
  ui.rerender(header())
  act(() => { fireEvent.click(add); fireEvent.click(add) })
  expect(set).toHaveBeenCalledTimes(1)
  expect(set).toHaveBeenCalledWith(category.id, ada.member_id, ada.binding, 2, true)
  await act(async () => pending.resolve())
  expect(add).toBeDisabled()
  expect(row("Ada").getByText("Not shared")).toBeVisible()
  await act(async () => refresh.resolve([saved, sam, sky, kim]))
  expect(button("Remove direct share Ada")).toBeEnabled()
  ui.rerender(header({}, true, true))
  await act(async () => fireEvent.click(button("Remove direct share Sky")))
  expect(set).toHaveBeenLastCalledWith(category.id, sky.member_id, sky.binding, 6, false)
  expect(row("Sky").getByText(inherited)).toBeVisible()
  expect(row("Sky").queryByText("Shared directly")).not.toBeInTheDocument()
})

it("offers only a fresh roster read after a refused read or an unconfirmed mutation", async () => {
  list.mockRejectedValueOnce(new Error("not exposed")).mockResolvedValueOnce([ada]).mockResolvedValueOnce([])
  set.mockRejectedValueOnce(new Error("not exposed"))
  render(header(), { wrapper: LocalizationProvider }); open()
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the member list.")
  fireEvent.click(button("Reload members"))
  fireEvent.click(await screen.findByRole("button", { name: "Grant view access Ada" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not confirm the change.")
  expect(screen.queryByText("Ada")).not.toBeInTheDocument()
  fireEvent.click(button("Reload members"))
  expect(await screen.findByText(/No recipients available\./)).toBeVisible()
  expect(set).toHaveBeenCalledTimes(1)
})

it("retires dismissed, actor-changed and category-changed reads and does not refresh after a retired write", async () => {
  const first = deferred<CategoryAccessMember[]>(), second = deferred<CategoryAccessMember[]>(), write = deferred<void>()
  list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValueOnce([ada]).mockResolvedValueOnce([sam])
  set.mockReturnValueOnce(write.promise)
  const ui = render(header(), { wrapper: LocalizationProvider }); open()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }); open()
  expect(list.mock.calls[0][1]?.aborted).toBe(true)
  await act(async () => first.resolve([ada]))
  expect(screen.queryByText("Ada")).not.toBeInTheDocument()
  const next = { id: "3f1c75a6-6685-4ba0-ba96-c824f71419ed" }
  ui.rerender(header(next))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(list.mock.calls[1][1]?.aborted).toBe(true)
  open()
  await act(async () => second.resolve([sky]))
  expect(screen.queryByText("Sky")).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole("button", { name: "Grant view access Ada" }))
  snapshot.mockReturnValue({ ...manager, actor: "other" }); ui.rerender(header(next))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  open()
  expect(await screen.findByText("Sam")).toBeVisible()
  await act(async () => write.resolve())
  expect(list).toHaveBeenCalledTimes(4)
  snapshot.mockReturnValue({ ...manager, read: { status: "denied" } }); ui.rerender(header(next))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})