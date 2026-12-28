import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { CommerceSettings } from "@/app/settings/commerce-settings"
import { getCommerceSettings, updateCommerceSettings } from "@/app/settings/commerce-actions"
import { readPolicies } from "@/app/settings/commerce-policies"
import { localeMessages } from "@/app/context/locale-catalog"

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => localeMessages.en[key] ?? key }),
}))
jest.mock("@/app/settings/commerce-actions", () => ({ getCommerceSettings: jest.fn(), updateCommerceSettings: jest.fn() }))
jest.mock("@/app/settings/settings-form-skeleton", () => ({ SettingsFormSkeleton: () => null }))

function mount() {
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <CommerceSettings actorId="actor" siteId="site" />
  </SWRConfig>)
}

beforeAll(() => { Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: jest.fn() }) })
afterAll(() => { Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView") })

it("loads all three policies and saves the selected shortage policy for the current site", async () => {
  const initial = readPolicies({ default_availability_mode: "inventory", decrement_stock_on: "never" })
  jest.mocked(getCommerceSettings).mockResolvedValue({ canEdit: true, policies: initial })
  jest.mocked(updateCommerceSettings).mockImplementation(async (_, policies) => ({ policies, canEdit: true }))
  mount()
  expect(await screen.findAllByRole("combobox")).toHaveLength(3)
  const save = screen.getByRole("button", { name: "Save" })
  expect(save).toBeDisabled()
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Stock shortage policy" }), { key: "ArrowDown" })
  fireEvent.keyDown(await screen.findByRole("option", { name: "Block the sale" }), { key: "Enter" })
  fireEvent.click(save)
  await waitFor(() => expect(updateCommerceSettings).toHaveBeenCalledWith("site", { ...initial, stock_shortage_policy: "block" }))
  expect(save).toBeDisabled()
})

it("offers a retry instead of a permanent loading state and respects read-only access", async () => {
  jest.mocked(getCommerceSettings).mockRejectedValueOnce(new Error("Unavailable"))
    .mockResolvedValue({ canEdit: false, policies: readPolicies({}) })
  mount()
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }))
  for (const field of await screen.findAllByRole("combobox")) expect(field).toBeDisabled()
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
})