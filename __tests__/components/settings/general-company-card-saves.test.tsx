import { act, fireEvent, render, waitFor, within } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { GeneralSection } from "@/app/components/settings/GeneralSection"
import { WebResourcesSection } from "@/app/components/settings/WebResourcesSection"
import { BusinessHoursSection } from "@/app/components/settings/BusinessHoursSection"
import { CompanyProfileCard } from "@/app/components/settings/CompanyProfileCard"
import { getSiteFormDefaults } from "@/app/components/settings/site-form-defaults"
import { handleSaveCompany, handleSaveGeneral } from "@/app/components/settings/save-general-settings"
import { useSettingsCardHydration } from "@/app/components/settings/use-settings-card-hydration"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import type { Site } from "@/app/context/site-types"
import type { SettingsCardSave } from "@/app/components/settings/settings-card-fields"

const mockSite = { id: "a", resource_urls: null } as Site
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
const options = { currentSite: mockSite, updateSite: jest.fn(), updateSettings: jest.fn(), setIsSaving: jest.fn(), refreshSites: jest.fn() }
const initial = { name: "Old", url: "", about: "", resource_urls: [] }
function Cards({ incoming = initial as Partial<SiteFormValues>, hours = false }) {
  const form = useForm<SiteFormValues>({ defaultValues: getSiteFormDefaults(incoming) })
  useSettingsCardHydration(form, incoming)
  const general: SettingsCardSave = (data, fields) => handleSaveGeneral(data, options, fields)
  return <FormProvider {...form}>
    <GeneralSection active onSave={general} /><WebResourcesSection active onSave={general} />
    {hours && <BusinessHoursSection onSave={(data, fields) => handleSaveCompany(data, options, fields)} />}
    <CompanyProfileCard onSave={(data, fields) => handleSaveCompany(data, options, fields)} />
  </FormProvider>
}
const info = () => within(document.getElementById("site-information")!)
const company = () => within(document.getElementById("company-profile")!)
const resources = () => within(document.getElementById("web-resources")!)
const rename = (value: string) => fireEvent.change(info().getByPlaceholderText("Enter your site name"), { target: { value } })
const aboutField = () => company().getByRole("textbox", {name:"settings.company.profile.about"})
const about = (value: string) => fireEvent.change(aboutField(), { target: { value } })
const infoSave = () => info().getByRole("button", { name: "Save" })
const companySave = () => company().getByRole("button", { name: "settings.company.common.save" })
beforeEach(() => { jest.clearAllMocks(); mockSite.resource_urls = null; jest.spyOn(console, "error").mockImplementation(() => {}) })
afterEach(() => jest.restoreAllMocks())

it("defaults the company workweek to Monday and loads a saved weekday without marking it dirty", async () => {
  const view = render(<Cards />)
  const weekday = () => company().getByRole('combobox',{name:'settings.company.profile.weekStart'})
  expect(weekday()).toHaveTextContent('Monday')
  view.rerender(<Cards incoming={{...initial, week_start:7}} />)
  expect(weekday()).toHaveTextContent('Sunday')
  expect(companySave()).toBeDisabled()
  expect(options.updateSettings).not.toHaveBeenCalled()
})

it("saves only the company legal name and allows clearing it to use the site name", async () => {
  render(<Cards />)
  const field = company().getByRole('textbox', { name:'settings.company.profile.legalName' })
  expect(field).toHaveAttribute('placeholder','Old')
  for (const value of ['Test Ltd', '']) {
    fireEvent.change(field,{target:{value}})
    fireEvent.click(companySave())
    await waitFor(() => expect(companySave()).toBeDisabled())
    expect(options.updateSettings).toHaveBeenLastCalledWith('a',{site_id:'a',legal_name:value || null})
  }
})

it("hydrates late detail without replacing a draft, then writes and acknowledges only edited fields of the card", async () => {
  const view = render(<Cards />)
  rename("My draft"); about("New about")
  expect(resources().getByRole("button", { name: "Add Resource" })).toBeDisabled()
  mockSite.resource_urls = [{ key: "Guide", url: "https://example.org" }]
  view.rerender(<Cards incoming={{ ...initial, name: "Server name", description: "Late description", industry: "retail", resource_urls: mockSite.resource_urls }} />)
  expect(info().getByPlaceholderText("Enter your site name")).toHaveValue("My draft")
  expect(info().getByPlaceholderText("Describe your site...")).toHaveValue("Late description")
  expect(resources().getByPlaceholderText("Resource name")).toHaveValue("Guide")
  fireEvent.click(infoSave())
  await waitFor(() => expect(infoSave()).toBeDisabled())
  expect(options.updateSite).toHaveBeenCalledWith({ id: "a", name: "My draft" })
  expect(options.updateSettings).not.toHaveBeenCalled()
  expect(companySave()).toBeEnabled()
  fireEvent.click(companySave())
  await waitFor(() => expect(companySave()).toBeDisabled())
  expect(options.updateSettings).toHaveBeenCalledWith("a", { site_id: "a", about: "New about" })
})

it("retains a failed Company save for retry and preserves edits made while retrying", async () => {
  options.updateSettings.mockRejectedValueOnce(new Error("denied"))
  render(<Cards />); about("First")
  fireEvent.click(companySave()); await waitFor(() => expect(companySave()).toBeEnabled())
  let finish!: () => void
  options.updateSettings.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  fireEvent.click(companySave()); about("Second")
  await act(async () => finish())
  expect(companySave()).toBeEnabled()
  expect(aboutField()).toHaveValue("Second")
  fireEvent.click(companySave()); await waitFor(() => expect(companySave()).toBeDisabled())
  expect(options.updateSettings.mock.calls.map(([, patch]) => patch.about)).toEqual(["First", "First", "Second"])
})

it("retains invalid General edits, then allows retry without validating unrelated empty fields", async () => {
  render(<Cards />); rename("")
  fireEvent.click(infoSave()); await waitFor(() => expect(infoSave()).toBeEnabled())
  expect(options.updateSite).not.toHaveBeenCalled()
  options.updateSite.mockRejectedValueOnce(new Error("permission denied"))
  rename("Retry"); fireEvent.click(infoSave()); await waitFor(() => expect(infoSave()).toBeEnabled())
  fireEvent.click(infoSave()); await waitFor(() => expect(infoSave()).toBeDisabled())
  expect(options.updateSite).toHaveBeenCalledTimes(2)
})

it("can clear the last saved web resource without submitting another card's draft", async () => {
  mockSite.resource_urls = [{ key: "Guide", url: "https://example.org" }]
  render(<Cards incoming={{ ...initial, resource_urls: mockSite.resource_urls }} />)
  rename("Pending")
  fireEvent.click(resources().getByRole("button", { name: "" }))
  expect(resources().getByRole("button", { name: "Save" })).toBeEnabled()
  fireEvent.click(resources().getByRole("button", { name: "Save" }))
  await waitFor(() => expect(resources().getByRole("button", { name: "Save" })).toBeDisabled())
  expect(options.updateSite).toHaveBeenCalledWith({ id: "a", resource_urls: [] })
  expect(infoSave()).toBeEnabled()
})

it("rejects an incomplete resource without deleting it or marking the draft as saved", async () => {
  mockSite.resource_urls = [{ key: "Guide", url: "https://example.org" }]
  render(<Cards incoming={{ ...initial, resource_urls: mockSite.resource_urls }} />)
  const url = resources().getByPlaceholderText("https://example.com/resource")
  fireEvent.change(url, { target: { value: "" } })
  const save = resources().getByRole("button", { name: "Save" })
  await act(async () => { fireEvent.click(save) })
  expect(options.updateSite).not.toHaveBeenCalled()
  expect(save).toBeEnabled()
  fireEvent.change(url, { target: { value: "https://new.example.org" } })
  fireEvent.click(save)
  await waitFor(() => expect(save).toBeDisabled())
  expect(options.updateSite).toHaveBeenCalledWith({ id: "a", resource_urls: [{ key: "Guide", url: "https://new.example.org" }] })
})

it("isolates a newly added schedule from unsaved Company profile changes", async () => {
  render(<Cards hours />)
  about("Pending profile")
  const hours = within(document.getElementById("business-hours")!)
  fireEvent.click(hours.getByRole("button", { name: "settings.company.hours.add" }))
  fireEvent.change(hours.getByRole("textbox"), { target: { value: "Weekdays" } })
  fireEvent.click(hours.getByRole("button", { name: "settings.company.hours.save" }))
  await waitFor(() => expect(hours.getByRole("button", { name: "settings.company.hours.save" })).toBeDisabled())
  expect(options.updateSettings).toHaveBeenCalledWith("a", {
    site_id: "a", business_hours: [expect.objectContaining({ name: "Weekdays" })],
  })
  expect(companySave()).toBeEnabled()
})
