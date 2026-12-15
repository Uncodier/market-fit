import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { toast } from "sonner"
import { SmtpEmailSection } from "@/app/components/settings/SmtpEmailSection"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import { secureTokensService } from "@/app/services/secure-tokens-service"

const mockUpdateSettings = jest.fn()
const whatsapp = { enabled: true }
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({
  currentSite: { id: "site-a", settings: { channels: { whatsapp } } }, updateSettings: mockUpdateSettings,
}) }))
jest.mock("@/app/services/secure-tokens-service", () => ({ secureTokensService: {
  storeEmailCredentials: jest.fn(), hasEmailCredentials: jest.fn(), deleteToken: jest.fn(),
} }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

function Setup({ previous = false }: { previous?: boolean }) {
  const form = useForm<SiteFormValues>({ defaultValues: { channels: { email: {
    email: "mail@example.com", enabled: true, password: previous ? "STORED_SECURELY" : "new-value",
    status: previous ? "synced" : "password_required",
  } } } })
  return <FormProvider {...form}><SmtpEmailSection active siteId="site-a" /></FormProvider>
}

beforeEach(() => jest.clearAllMocks())
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Credentials Securely" }))

it("does not write synced settings or hide the retry password after storage fails", async () => {
  jest.mocked(secureTokensService.storeEmailCredentials).mockResolvedValue(false)
  render(<Setup />)
  save()
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(mockUpdateSettings).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue("new-value")).toBeInTheDocument()
})

it("waits for settings persistence and permits retry after the token alone was stored", async () => {
  jest.mocked(secureTokensService.storeEmailCredentials).mockResolvedValue(true)
  jest.mocked(secureTokensService.hasEmailCredentials).mockResolvedValue(true)
  mockUpdateSettings.mockRejectedValueOnce(new Error("write failed")).mockResolvedValueOnce(undefined)
  render(<Setup />)
  save()
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(toast.success).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue("new-value")).toBeInTheDocument()
  save()
  expect(await screen.findByText("Email password stored securely")).toBeVisible()
  expect(mockUpdateSettings).toHaveBeenLastCalledWith("site-a", { channels: { email: expect.objectContaining({
    enabled: true, email: "mail@example.com", password: "PASSWORD_PRESENT", status: "synced",
  }) } })
  expect(JSON.stringify(mockUpdateSettings.mock.calls)).not.toContain("new-value")
  expect(screen.queryByDisplayValue("new-value")).not.toBeInTheDocument()
})

it("recovers a previously synced form when the corresponding token is missing", async () => {
  jest.mocked(secureTokensService.hasEmailCredentials).mockResolvedValue(false)
  render(<Setup previous />)
  await waitFor(() => expect(screen.getByPlaceholderText("••••••••••••")).toHaveValue(""))
  expect(screen.queryByText("Email password stored securely")).not.toBeInTheDocument()
  expect(secureTokensService.storeEmailCredentials).not.toHaveBeenCalled()
})
