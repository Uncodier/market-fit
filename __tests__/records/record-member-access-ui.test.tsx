import type { ComponentProps } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import { RecordMemberAccess } from "@/app/records/[id]/components/RecordMemberAccess"
import { RecordToolbar } from "@/app/records/[id]/components/RecordToolbar"
import { listRecordAccessMembers, setRecordMemberAccess, type RecordAccessMember } from "@/app/records/lib/record-member-access"

jest.mock("@/app/context/WorkspaceAccessSnapshot", () => ({ useWorkspaceAccessSnapshot: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useOptionalSite: () => mockSite }))
jest.mock("@/app/records/lib/record-member-access", () => ({ listRecordAccessMembers: jest.fn(), setRecordMemberAccess: jest.fn() }))

const list = jest.mocked(listRecordAccessMembers)
const set = jest.mocked(setRecordMemberAccess)
const snapshot = jest.mocked(useWorkspaceAccessSnapshot)
const record = { id: "rec-1", site_id: "site-1", source_type: null, source_id: null, record_can_edit: true }
const manager = { actor: "manager-a", siteId: record.site_id, retry: jest.fn(),
  read: { status: "ready" as const, role: "owner" as const, locationRestricted: false, blockedScreens: [] } }
let mockSite = { currentSite: { id: record.site_id }, isLoading: false }
const native = (overrides: Partial<ComponentProps<typeof RecordMemberAccess>["record"]> = {}, documentSettled = true) =>
  <RecordMemberAccess documentSettled={documentSettled} record={{ ...record, ...overrides }} />
const ada: RecordAccessMember = { member_id: "member-a", acl_revision: 0, binding: "incarnation-a", can_grant: true, display_name: "Ada", explicit_access: false, inherited_access: false }
const sam = { ...ada, member_id: "member-b", display_name: "Sam", inherited_access: true }
const sky = { ...ada, member_id: "member-c", acl_revision: 7, display_name: "Sky", explicit_access: true, inherited_access: true }
const inherited = "Covered by workspace or assignment rules"
const button = (name: string) => screen.getByRole("button", { name })
const open = () => fireEvent.click(button("Share record"))
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

beforeEach(() => {
  list.mockReset()
  set.mockReset()
  mockSite = { currentSite: { id: record.site_id }, isLoading: false }
  snapshot.mockReturnValue(manager)
})

it("shows a lazy share action only for a verified same-site manager", () => {
  const ui = render(native(), { wrapper: LocalizationProvider })
  expect(button("Share record")).toBeVisible()
  snapshot.mockReturnValue({ ...manager, read: { ...manager.read, role: "admin" } })
  ui.rerender(native())
  expect(button("Share record")).toBeVisible()
  for (const scope of [null, { ...manager, actor: undefined }, { ...manager, siteId: "another" }, { ...manager, read: undefined },
    { ...manager, read: { status: "unavailable" } }, { ...manager, read: { status: "denied" } },
    { ...manager, read: { ...manager.read, status: "legacy" } }, { ...manager, read: { ...manager.read, locationRestricted: true } },
    { ...manager, read: { ...manager.read, blockedScreens: ["records"] } },
    { ...manager, read: { ...manager.read, role: "collaborator" } }, { ...manager, read: { ...manager.read, role: "marketing" } },
  ] satisfies ReturnType<typeof useWorkspaceAccessSnapshot>[]) {
    snapshot.mockReturnValue(scope)
    ui.rerender(native())
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  }
  snapshot.mockReturnValue(manager)
  mockSite.isLoading = true
  ui.rerender(native())
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  mockSite = { currentSite: { id: "another" }, isLoading: false }
  ui.rerender(native())
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  mockSite.currentSite.id = "demo-workspace"
  snapshot.mockReturnValue({ ...manager, siteId: mockSite.currentSite.id })
  ui.rerender(native({ site_id: mockSite.currentSite.id }))
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(list).not.toHaveBeenCalled()
})

it.each([{ record_can_edit: false }, { record_can_edit: undefined }, { source_type: "feedback" }, { source_id: "external" }, { source_type: undefined }])(
  "excludes share-only, managed or unverified records: %p", overrides => {
    render(native(overrides), { wrapper: LocalizationProvider })
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })

it("opens from the compact toolbar with a localized accessible name and returns focus on Escape", async () => {
  list.mockResolvedValueOnce([ada])
  render(<LocalizationProvider preferredLocale="es"><RecordToolbar editor={null} activeView="document" hasChanges={false}
    isSaving={false} saveStatus="saved" isEditorFocused={false} isRightPanelOpen={false} saveLabel="Guardar"
    onSave={jest.fn()} onReload={jest.fn()} onDelete={jest.fn()} onToggleRightPanel={jest.fn()} accessAction={native()} />
  </LocalizationProvider>)
  const trigger = button("Compartir registro")
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog")
  act(() => trigger.focus())
  fireEvent.click(trigger)
  expect(await screen.findByRole("button", { name: "Permitir la consulta Ada" })).toBeVisible()
  expect(screen.getByRole("dialog", { name: "Compartir registro" })).toHaveAccessibleDescription(/No se conceden permisos de edición/)
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  await waitFor(() => expect(trigger).toHaveFocus())
})

it("grants and removes only direct shares and uses fresh roster flags rather than optimistic state", async () => {
  const write = deferred<void>()
  const refresh = deferred<RecordAccessMember[]>()
  list.mockResolvedValueOnce([ada, sam, sky]).mockReturnValueOnce(refresh.promise).mockResolvedValueOnce([ada, sam, { ...sky, explicit_access: false }])
  set.mockReturnValueOnce(write.promise).mockResolvedValueOnce(undefined)
  render(native(), { wrapper: LocalizationProvider })
  open()
  expect(screen.getByRole("dialog", { name: "Share record" })).toHaveAccessibleDescription(/does not grant editing rights/)
  const rows = await screen.findAllByRole("listitem")
  expect(within(rows[0]).getByText("Not shared")).toBeVisible()
  expect(within(rows[1]).getByText(inherited)).toBeVisible()
  expect(within(rows[1]).queryByRole("button")).not.toBeInTheDocument()
  expect(within(rows[2]).getByText(inherited)).toBeVisible()
  expect(within(rows[2]).getByText("Shared directly")).toBeVisible()
  const grant = button("Grant view access Ada")
  act(() => { fireEvent.click(grant); fireEvent.click(grant) })
  expect(set).toHaveBeenCalledTimes(1)
  expect(set).toHaveBeenCalledWith(record.id, ada.member_id, ada.binding, ada.acl_revision, true)
  expect(grant).toBeDisabled()
  expect(button("Remove share Sky")).toBeDisabled()
  expect(within(rows[0]).getByText("Not shared")).toBeVisible()
  await act(async () => write.resolve())
  expect(list).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenLastCalledWith(record.id, expect.any(AbortSignal))
  expect(grant).toBeDisabled()
  expect(within(rows[0]).getByText("Not shared")).toBeVisible()
  await act(async () => refresh.resolve([{ ...ada, explicit_access: true }, sam, sky]))
  expect(button("Remove share Ada")).toBeEnabled()
  await act(async () => fireEvent.click(button("Remove share Sky")))
  expect(set).toHaveBeenLastCalledWith(record.id, sky.member_id, sky.binding, sky.acl_revision, false)
  expect(within(rows[2]).getByText(inherited)).toBeVisible()
  expect(within(rows[2]).queryByText("Shared directly")).not.toBeInTheDocument()
  expect(within(rows[2]).queryByRole("button")).not.toBeInTheDocument()
  expect(button("Grant view access Ada")).toBeEnabled()
})

it("offers a roster reload for failed reads and unconfirmed writes, without replaying a mutation", async () => {
  list.mockRejectedValueOnce(new Error("database details")).mockResolvedValueOnce([ada]).mockResolvedValue([])
  set.mockRejectedValueOnce(new Error("transport details"))
  render(native(), { wrapper: LocalizationProvider })
  open()
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the member list.")
  expect(screen.queryByText(/No recipients available\./)).not.toBeInTheDocument()
  fireEvent.click(button("Reload members"))
  fireEvent.click(await screen.findByRole("button", { name: "Grant view access Ada" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not confirm the change.")
  expect(screen.queryByRole("listitem")).not.toBeInTheDocument()
  fireEvent.click(button("Reload members"))
  expect(await screen.findByText(/No recipients available\..*active and have access to Records/)).toBeVisible()
  expect(button("Reload members")).toBeEnabled()
  expect(set).toHaveBeenCalledTimes(1)
})

it("retires dismissed reads and late replies from a different record", async () => {
  const dismissed = deferred<RecordAccessMember[]>()
  const previous = deferred<RecordAccessMember[]>()
  list.mockReturnValueOnce(dismissed.promise).mockReturnValueOnce(previous.promise).mockResolvedValueOnce([sam])
  const ui = render(native(), { wrapper: LocalizationProvider })
  open()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  open()
  await act(async () => dismissed.resolve([ada]))
  expect(screen.queryByText(ada.display_name)).not.toBeInTheDocument()
  ui.rerender(native({ id: "rec-2" }))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  open()
  expect(await screen.findByText(sam.display_name)).toBeVisible()
  expect(list).toHaveBeenLastCalledWith("rec-2", expect.any(AbortSignal))
  await act(async () => previous.resolve([ada]))
  expect(screen.queryByText(ada.display_name)).not.toBeInTheDocument()
})

it("clears an open roster on actor change and does not re-read after an old actor's write", async () => {
  const previous = deferred<void>()
  list.mockResolvedValueOnce([ada]).mockResolvedValueOnce([sam])
  set.mockReturnValueOnce(previous.promise)
  const ui = render(native(), { wrapper: LocalizationProvider })
  open()
  fireEvent.click(await screen.findByRole("button", { name: "Grant view access Ada" }))
  snapshot.mockReturnValue({ ...manager, actor: "manager-b" })
  ui.rerender(native())
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(screen.queryByText(ada.display_name)).not.toBeInTheDocument()
  open()
  expect(await screen.findByText(sam.display_name)).toBeVisible()
  await act(async () => previous.resolve())
  expect(list).toHaveBeenCalledTimes(2)
  snapshot.mockReturnValue({ ...manager, actor: "manager-b", read: { status: "denied" } })
  ui.rerender(native())
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})

it("disables new grants while the local document is unsettled without blocking revocation", async () => {
  list.mockResolvedValue([ada, sky]); set.mockResolvedValue(undefined)
  const ui = render(native(), { wrapper: LocalizationProvider })
  open(); expect(await screen.findByRole("button", { name: "Grant view access Ada" })).toBeEnabled()
  ui.rerender(native({}, false))
  expect(screen.getByText(/save your changes or reload/i)).toBeVisible()
  expect(button("Grant view access Ada")).toBeDisabled(); fireEvent.click(button("Grant view access Ada"))
  expect(set).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(button("Remove share Sky")))
  expect(set).toHaveBeenCalledWith(record.id, sky.member_id, sky.binding, sky.acl_revision, false)
  ui.rerender(native()); expect(button("Grant view access Ada")).toBeEnabled()
})
