import { handleSaveChannels } from "@/app/components/settings/save-channel-settings"
import { handleSave } from "@/app/components/settings/save-all-settings"
import { adaptSiteToForm } from "@/app/components/settings/data-adapter"
import { secureTokensService } from "@/app/services/secure-tokens-service"
import { toast } from "sonner"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import type { Site } from "@/app/context/SiteContext"

jest.mock("@/app/services/secure-tokens-service", () => ({ secureTokensService: {
  storeEmailCredentials: jest.fn(), hasEmailCredentials: jest.fn(),
} }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

const address = "mail@example.com"
function fixture(password = "", savedPassword = "") {
  const email = { enabled: true, email: address, password, status: "synced" }
  const currentSite = { id: "site-a", settings: { channels: { email: { ...email, password: savedPassword } } } } as Site
  const options = { currentSite, updateSite: jest.fn(), updateSettings: jest.fn(), setIsSaving: jest.fn(), refreshSites: jest.fn() }
  return { options, data: { channels: { email } } as SiteFormValues }
}

beforeEach(() => { jest.resetAllMocks(); jest.spyOn(console, "error").mockImplementation(() => {}) })
afterEach(() => jest.restoreAllMocks())

it.each([false, true])("aborts both writes when secure storage fails (reject: %s)", async reject => {
  const { options, data } = fixture("new-value")
  const store = jest.mocked(secureTokensService.storeEmailCredentials)
  if (reject) store.mockRejectedValue(new Error("unavailable")); else store.mockResolvedValue(false)
  expect(await handleSaveChannels(data, options)).toBe(false)
  expect(options.updateSite).not.toHaveBeenCalled()
  expect(options.updateSettings).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(data.channels?.email.password).toBe("new-value")
})

it("persists only the storage marker after the token write succeeds", async () => {
  const { options, data } = fixture("new-value")
  jest.mocked(secureTokensService.storeEmailCredentials).mockResolvedValue(true)
  expect(await handleSaveChannels(data, options)).toBe(true)
  expect(secureTokensService.storeEmailCredentials).toHaveBeenCalledWith("site-a", address, "new-value")
  expect(options.updateSettings.mock.calls[0][1].channels.email).toMatchObject({ password: "PASSWORD_PRESENT", status: "synced" })
  expect(JSON.stringify(options.updateSettings.mock.calls)).not.toContain("new-value")
})

it.each(["PASSWORD_PRESENT", "STORED_SECURELY"])("checks the existing token rather than storing %s as a password", async marker => {
  const { options, data } = fixture(marker, "PASSWORD_PRESENT")
  jest.mocked(secureTokensService.hasEmailCredentials).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await handleSaveChannels(data, options)).toBe(false)
  expect(options.updateSettings).not.toHaveBeenCalled()
  expect(await handleSaveChannels(data, options)).toBe(true)
  expect(secureTokensService.hasEmailCredentials).toHaveBeenCalledWith("site-a", address)
  expect(secureTokensService.storeEmailCredentials).not.toHaveBeenCalled()
  expect(options.updateSettings.mock.calls[0][1].channels.email.password).toBe("PASSWORD_PRESENT")
})

it("does not infer stored credentials from enabled or synced alone", async () => {
  const { options, data } = fixture()
  expect(adaptSiteToForm(options.currentSite).channels?.email).toMatchObject({ password: "", status: "password_required" })
  expect(await handleSaveChannels(data, options)).toBe(true)
  expect(options.updateSettings.mock.calls[0][1].channels.email).toMatchObject({ password: "", status: "password_required" })
})

it("does not carry a saved marker to a different email address", async () => {
  const { options, data } = fixture("STORED_SECURELY", "PASSWORD_PRESENT")
  data.channels.email.email = "changed@example.com"
  expect(await handleSaveChannels(data, options)).toBe(true)
  expect(options.updateSettings.mock.calls[0][1].channels.email).toMatchObject({
    email: "changed@example.com", password: "", status: "password_required",
  })
  expect(secureTokensService.storeEmailCredentials).not.toHaveBeenCalled()
})

it("also prevents Save All from falling back to plaintext after token storage failure", async () => {
  const { options, data } = fixture("new-value")
  jest.spyOn(console, "log").mockImplementation(() => {})
  jest.mocked(secureTokensService.storeEmailCredentials).mockResolvedValue(false)
  await handleSave({ ...data, name: "Mail", url: "https://example.com" }, options)
  expect(secureTokensService.storeEmailCredentials).toHaveBeenCalled()
  expect(options.updateSite).not.toHaveBeenCalled()
  expect(options.updateSettings).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
})
