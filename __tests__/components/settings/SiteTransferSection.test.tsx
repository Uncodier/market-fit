import { act, fireEvent, render, screen } from "@testing-library/react"
import { SiteTransferSection } from "@/app/components/settings/SiteTransferSection"
import { useSite } from "@/app/context/SiteContext"
import { useAuth } from "@/app/hooks/use-auth"
import { siteMembersService } from "@/app/services/site-members-service"

jest.mock("@/app/context/SiteContext", () => ({ useSite: jest.fn() }))
jest.mock("@/app/hooks/use-auth", () => ({ useAuth: jest.fn() }))
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => null }))
jest.mock("@/app/services/site-members-service", () => ({ siteMembersService: { getMembers: jest.fn() } }))
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

const list = jest.mocked(siteMembersService.getMembers)
const request = jest.mocked(fetch)
const post = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const readStatus = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
const transferred = jest.fn()
const owner = "owner-user"
const site = "workspace-one"
const recipient = "00000000-0000-4000-8000-000000000003"
const email = "external@example.test"
const password = " synthetic password "
const cancelButton = () => screen.queryByRole("button", { name: "Cancel pending invitation" })
const activeExpiry = () => new Date(Date.now() + 60000).toISOString()
function selectSite(id: string, user_id = owner, loading = false) {
  jest.mocked(useSite).mockReturnValue({ currentSite: { id, user_id, name: id }, isLoading: loading,
    ownershipTransferred: transferred } as unknown as ReturnType<typeof useSite>)
}
function open() { fireEvent.click(screen.getByRole("button", { name: "Transfer ownership" })) }
function fill() {
  fireEvent.change(screen.getByLabelText("New owner's email"), { target: { value: email } })
  fireEvent.change(screen.getByLabelText("Account password"), { target: { value: password } })
}
function reply(body: unknown) { return { ok: true, json: async () => body } as Response }
beforeEach(() => {
  selectSite(site)
  jest.mocked(useAuth).mockReturnValue({ user: { id: owner }, isLoading: false } as ReturnType<typeof useAuth>)
  transferred.mockReset()
  list.mockReset()
  post.mockReset()
  readStatus.mockReset().mockImplementation(async () => reply({ expiresAt: null }))
  request.mockReset().mockImplementation((input, init) => (init?.method === "POST" ? post : readStatus)(input, init))
})

it.each(["other-owner", "site-mismatch", "site-loading", "auth-loading", "signed-out"])("hides the action for %s", state => {
  if (state === "other-owner") selectSite(site, "another-user")
  if (state === "site-loading") selectSite(site, owner, true)
  if (state === "auth-loading" || state === "signed-out") {
    jest.mocked(useAuth).mockReturnValue({ user: state === "signed-out" ? null : { id: owner }, isLoading: state === "auth-loading" } as ReturnType<typeof useAuth>)
  }
  render(<SiteTransferSection siteId={state === "site-mismatch" ? "another-site" : site} />)
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(list).not.toHaveBeenCalled()
  expect(readStatus).not.toHaveBeenCalled()
})

it("does not list or look up users, double-submit, or persist a client-selected ID", async () => {
  const parentSubmit = jest.fn()
  render(<form onSubmit={parentSubmit}><SiteTransferSection siteId={site} /></form>)
  open()
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Confirm transfer" })).toBeDisabled()
  fill()
  expect(post).not.toHaveBeenCalled()
  expect(list).not.toHaveBeenCalled()
  let finish!: (response: Response) => void
  post.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const form = screen.getByLabelText("Account password").closest("form")!
  fireEvent.submit(form); fireEvent.submit(form)
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith("/api/sites/transfer-ownership", expect.objectContaining({
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
    body: JSON.stringify({ siteId: site, email, password }),
  }))
  expect(parentSubmit).not.toHaveBeenCalled()
  await act(async () => finish(reply({ success: true, status: "transferred", newOwnerId: recipient })))
  expect(transferred).toHaveBeenCalledWith(site, owner, recipient)
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("reports an invitation without demoting the sender, and can cancel without listing pending recipients", async () => {
  readStatus.mockResolvedValueOnce(reply({ expiresAt: null })).mockResolvedValueOnce(reply({ expiresAt: activeExpiry() }))
  post.mockResolvedValueOnce(reply({ success: true, status: "invited" })).mockResolvedValueOnce(reply({ success: true }))
  render(<SiteTransferSection siteId={site} />); open(); fill()
  fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }))
  expect(await screen.findByRole("status")).toHaveTextContent(`Invitation sent to ${email}`)
  fireEvent.click(await screen.findByRole("button", { name: "Cancel pending invitation" }))
  expect(screen.queryByLabelText("New owner's email")).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Revoke invitation" })).toBeDisabled()
  fireEvent.change(screen.getByLabelText("Account password"), { target: { value: password } })
  fireEvent.click(screen.getByRole("button", { name: "Revoke invitation" }))
  expect(await screen.findByText(/There is no pending ownership invitation/)).toBeVisible()
  expect(cancelButton()).not.toBeInTheDocument()
  expect(post).toHaveBeenLastCalledWith("/api/sites/transfer-ownership/cancel", expect.objectContaining({ body: JSON.stringify({ siteId: site, password }) }))
  expect(list).not.toHaveBeenCalled(); expect(transferred).not.toHaveBeenCalled()
})

it.each([{ success: true }, { success: true, status: "transferred", newOwnerId: "invalid" }, { error: "Incorrect password." }])("never claims transfer for incomplete or rejected replies", async body => {
  post.mockResolvedValue(reply(body))
  render(<SiteTransferSection siteId={site} />); open(); fill()
  fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }))
  expect(await screen.findByRole("alert")).toBeVisible()
  expect(screen.getByLabelText("Account password")).toHaveValue("")
  expect(transferred).not.toHaveBeenCalled()
})

it("discards the address and password on site switch and dialog close", async () => {
  const view = render(<SiteTransferSection siteId={site} />); open(); fill()
  selectSite("workspace-two"); view.rerender(<SiteTransferSection siteId="workspace-two" />)
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); open()
  expect(screen.getByLabelText("New owner's email")).toHaveValue("")
  expect(screen.getByLabelText("Account password")).toHaveValue("")
  fill(); fireEvent.click(screen.getByRole("button", { name: "Dismiss" })); open()
  expect(screen.getByLabelText("Account password")).toHaveValue("")
  expect(post).not.toHaveBeenCalled()
  await act(async () => {})
})

it.each([null, "2020-01-01T00:00:00Z", "invalid"])("hides cancellation for expiry %s", async expiresAt => {
  readStatus.mockResolvedValue(reply({ expiresAt }))
  render(<SiteTransferSection siteId={site} />)
  await act(async () => {})
  expect(cancelButton()).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Transfer ownership" })).toBeEnabled()
  expect(readStatus).toHaveBeenCalledWith(`/api/sites/transfer-ownership/status?siteId=${site}`, expect.objectContaining({ cache: "no-store" }))
})

it("restores an active invitation on mount and hides it when it expires", async () => {
  jest.useFakeTimers()
  try {
    readStatus.mockResolvedValue(reply({ expiresAt: activeExpiry() }))
    render(<SiteTransferSection siteId={site} />)
    expect(cancelButton()).not.toBeInTheDocument()
    await act(async () => {})
    expect(cancelButton()).toBeVisible()
    act(() => jest.advanceTimersByTime(60000))
    expect(cancelButton()).not.toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

it("checks for an invitation even when mail delivery fails", async () => {
  readStatus.mockResolvedValueOnce(reply({ expiresAt: null })).mockResolvedValueOnce(reply({ expiresAt: activeExpiry() }))
  post.mockResolvedValue(reply({ error: "Invitation delivery could not be confirmed." }))
  render(<SiteTransferSection siteId={site} />); open(); fill()
  fireEvent.click(screen.getByRole("button", { name: "Confirm transfer" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Invitation delivery could not be confirmed")
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
  expect(await screen.findByRole("button", { name: "Cancel pending invitation" })).toBeVisible()
})

it("ignores an old site's in-flight status after switching sites", async () => {
  let finish!: (response: Response) => void
  readStatus.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const view = render(<SiteTransferSection siteId={site} />)
  selectSite("workspace-two"); view.rerender(<SiteTransferSection siteId="workspace-two" />)
  await act(async () => finish(reply({ expiresAt: activeExpiry() })))
  expect(cancelButton()).not.toBeInTheDocument()
})
