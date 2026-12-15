import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { AdsConnectorsSettings } from "@/app/settings/ads-connectors-settings"
import { ADS_PLATFORMS } from "@/app/settings/ads-settings-config"
import { readTabAttempt } from "@/app/connectors/callback/tab-continuation"
import { connector, deferred, detail, jsonResponse, translate } from "../connectors/fixtures"

let mockSiteId = "site-1"
let mockUserId = "actor-1"
let mockAllowed = true
let mockScope: "loading" | "ready" | "denied" = "ready"
const mockRetryScope = jest.fn()

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: mockSiteId }, isLoading: false }) }))
jest.mock("@/app/components/auth/auth-context", () => ({ useAuthContext: () => ({ user: { id: mockUserId }, isLoading: false }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: translate }) }))
jest.unmock("next/image")
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({
  canAccessNavKey: () => mockAllowed, screenScopeStatus: mockScope, retryScreenScope: mockRetryScope,
}) }))

const fetchMock = jest.mocked(fetch)
const expectedSetup = "a".repeat(64)
const meta = { ...detail, connections: [], auth_configs: [], toolkit: { ...detail.toolkit, slug: "metaads", name: "Meta Ads" },
  connection_setup: { kind: "managed_oauth", auth_scheme: "OAUTH2", setup_key: expectedSetup } }
const metaAccount = { ...connector, id: "meta-account", toolkit_slug: "metaads", display_name: "Acme Meta", enabled: true, can_use: true }
const googleAccount = { ...connector, id: "google-account", toolkit_slug: "googleads", display_name: "Acme Google", provider_status: "EXPIRED" }

const directory = (items: unknown[] = [], can_manage = true) => jsonResponse({ items, can_manage })

beforeEach(() => {
  mockSiteId = "site-1"
  mockUserId = "actor-1"
  mockAllowed = true
  mockScope = "ready"
  fetchMock.mockReset()
  sessionStorage.clear()
})

test("loads the workspace directory once, shows only ads accounts, and links to exact saved accounts", async () => {
  const receipt = deferred<Response>()
  fetchMock.mockReturnValue(receipt.promise)
  render(<AdsConnectorsSettings />)
  expect(screen.getByRole("status", { name: "Loading ad connections…" })).toBeVisible()
  expect(screen.queryByRole("button", { name: /connect meta ads/i })).not.toBeInTheDocument()
  await act(async () => receipt.resolve(directory([metaAccount, googleAccount, connector])))

  const metaCard = screen.getByRole("region", { name: "Meta Ads" })
  expect(within(metaCard).getByText("Connected")).toBeVisible()
  expect(within(metaCard).getByRole("link", { name: "Manage: Acme Meta" })).toHaveAttribute("href", "/connectors/metaads?connector=meta-account&workspace=site-1")
  expect(within(metaCard).getByRole("button", { name: "Add Meta Ads account" })).toBeVisible()
  expect(within(screen.getByRole("region", { name: "Google Ads" })).getByText("Reconnect required")).toBeVisible()
  expect(within(screen.getByRole("region", { name: "TikTok Ads" })).getByText("No accounts connected yet")).toBeVisible()
  expect(screen.queryByText("Sales mailbox")).not.toBeInTheDocument()
  const onPage = screen.getByRole("navigation", { name: translate("onThisPage") })
  expect(within(onPage).getAllByRole("button")).toHaveLength(ADS_PLATFORMS.length + 1)
  const target = document.getElementById("ads-platform-tiktok_ads")!
  target.scrollIntoView = jest.fn()
  fireEvent.click(within(onPage).getByRole("button", { name: "TikTok Ads" }))
  expect(target.scrollIntoView).toHaveBeenCalled()
  expect(screen.getByRole("link", { name: "Browse connectors" })).toHaveAttribute("href", "/connectors")
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/connectors/connections?site_id=site-1"])
})

test("starts the existing hosted authorization only after consent and remembers the Ads return destination", async () => {
  fetchMock.mockResolvedValueOnce(directory()).mockResolvedValueOnce(jsonResponse(meta)).mockResolvedValueOnce(jsonResponse({
    attempt_id: "11111111-1111-4111-8111-111111111111", continuation: "b".repeat(64), redirect_url: "https://connect.composio.dev/link",
  }))
  const navigation = jest.spyOn(console, "error").mockImplementation((error: unknown) => {
    if (!String(error).includes("Not implemented: navigation")) throw error
  })
  try {
    render(<AdsConnectorsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Connect Meta Ads" }))
    const consent = await screen.findByRole("button", { name: "Continue to authorization" })
    expect(screen.getByRole("dialog", { name: "Connect Meta Ads" })).toHaveAccessibleDescription(/does not enable Robots Ask/)
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      "/api/connectors/connections?site_id=site-1", "/api/connectors/catalog/metaads?site_id=site-1",
    ])
    fireEvent.click(consent)
    await waitFor(() => expect(readTabAttempt()?.source).toBe("ads_settings"))
    expect(fetchMock).toHaveBeenLastCalledWith("/api/connectors/auth-attempts/hosted", expect.objectContaining({ method: "POST",
      body: JSON.stringify({ site_id: "site-1", toolkit_slug: "metaads", expected_setup: expectedSetup }) }))
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Not implemented: navigation") }))
    expect(screen.queryByText("Connected")).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  } finally { navigation.mockRestore() }
})

test("dismissing setup while loading aborts the detail request and restores focus to the platform", async () => {
  const pending = deferred<Response>()
  fetchMock.mockResolvedValueOnce(directory()).mockReturnValueOnce(pending.promise)
  render(<AdsConnectorsSettings />)
  const trigger = await screen.findByRole("button", { name: "Connect Meta Ads" })
  fireEvent.click(trigger)
  const dialog = screen.getByRole("dialog", { name: "Connect Meta Ads" })
  expect(within(dialog).getByRole("status", { name: "Checking available sign-in options…" })).toBeVisible()
  const signal = fetchMock.mock.calls[1][1]?.signal
  fireEvent.keyDown(dialog, { key: "Escape" })
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(signal?.aborted).toBe(true)
  await act(async () => pending.resolve(jsonResponse(meta)))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test.each([
  [jsonResponse({ error: { code: "PROVIDER_NOT_FOUND" } }, 404), /platform is not available/],
  [jsonResponse({ ...meta, connection_setup: { kind: "admin_oauth" } }), /project administrator to enable an approved OAuth configuration/],
  [jsonResponse({ ...meta, can_manage: false }), /do not have access/],
  [jsonResponse({ ...meta, connection_setup: undefined, auth_configs: detail.auth_configs }), /not available to connect/],
] as const)("does not offer authorization for unavailable, administrator-only or legacy setup (%#)", async (response, message) => {
  fetchMock.mockResolvedValueOnce(directory()).mockResolvedValueOnce(response)
  render(<AdsConnectorsSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Connect Meta Ads" }))
  await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent(message))
  expect(screen.queryByRole("button", { name: "Continue to authorization" })).not.toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test("read-only members can review visible accounts but cannot start a connection", async () => {
  fetchMock.mockResolvedValueOnce(directory([metaAccount], false))
  render(<AdsConnectorsSettings />)
  expect(await screen.findByRole("link", { name: "View account: Acme Meta" })).toBeVisible()
  expect(screen.getByText("Only workspace owners and admins can connect new accounts.")).toBeVisible()
  expect(screen.queryByRole("button", { name: /(?:connect|add) .* ads/i })).not.toBeInTheDocument()
})

test("separates a failed account read from an empty workspace and lets the user retry", async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: "UPSTREAM_UNAVAILABLE" } }, 502)).mockResolvedValueOnce(directory())
  render(<AdsConnectorsSettings />)
  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent("The connector API is unreachable")
  expect(screen.queryByText("No accounts connected yet")).not.toBeInTheDocument()
  fireEvent.click(within(alert).getByRole("button", { name: "Refresh status" }))
  expect(await screen.findByRole("button", { name: "Connect Meta Ads" })).toBeVisible()
})

test.each(["site", "actor"])("discards setup and its pending response when the %s changes", async scope => {
  const pending = deferred<Response>()
  fetchMock.mockResolvedValueOnce(directory([metaAccount])).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(directory())
  const view = render(<AdsConnectorsSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Add Meta Ads account" }))
  const signal = fetchMock.mock.calls[1][1]?.signal
  if (scope === "site") mockSiteId = "site-2"
  else mockUserId = "actor-2"
  view.rerender(<AdsConnectorsSettings />)
  await act(async () => pending.resolve(jsonResponse(meta)))
  expect(signal?.aborted).toBe(true)
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(screen.queryByText("Acme Meta")).not.toBeInTheDocument()
  expect(await screen.findByRole("button", { name: "Connect Meta Ads" })).toBeVisible()
  expect(fetchMock.mock.calls[2][0]).toBe(`/api/connectors/connections?site_id=${mockSiteId}`)
})

test("does not request accounts in blocked, unresolved or demo workspaces", () => {
  mockAllowed = false
  const view = render(<AdsConnectorsSettings />)
  expect(screen.getByRole("alert")).toHaveTextContent("You do not have access")
  mockAllowed = true
  mockScope = "loading"
  view.rerender(<AdsConnectorsSettings />)
  expect(screen.getByRole("status", { name: "Loading ad connections…" })).toBeVisible()
  mockSiteId = "demo-saas-en-123"
  view.rerender(<AdsConnectorsSettings />)
  expect(screen.getByRole("status")).toHaveTextContent("Choose a live workspace")
  expect(fetchMock).not.toHaveBeenCalled()
})