import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ReadonlyURLSearchParams, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import ContextPage from "@/app/context/page"
import type { Site } from "@/app/context/site-types"
import { getCompanySections } from "@/app/settings/settings-navigation"
import { localeMessages } from "@/app/context/locale-catalog"

jest.mock("next/navigation", () => ({ ...jest.requireActual("next/navigation"), useSearchParams: jest.fn() }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock("@/app/hooks/use-prevent-refresh", () => ({ useSimpleRefreshPrevention: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({
  currentSite: mockSite, isLoading: mockLoading, updateSettings: mockUpdateSettings,
}) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: mockTranslate }) }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: "header" }))
jest.mock("@/app/components/ui/quick-nav", () => ({
  QuickNav: ({ sections }: { sections: { id: string; title: string }[] }) => (
    <nav>{sections.map(({ id, title }) => <a key={id} href={`#${id}`}>{title}</a>)}</nav>
  ),
}))
jest.mock("@/app/components/settings/save-handlers", () => ({}))
jest.mock("@/app/components/settings/context-form", () => ({ ContextForm: () => null }))

const existingGoals = { quarterly: "Launch a pilot", yearly: "Expand the pilot", fiveYear: "Grow regionally", tenYear: "Grow globally" }
const existingSwot = { strengths: "Experienced team", weaknesses: "Small team", opportunities: "New market", threats: "New competitors" }
const initialSite: Site = {
  id: "test-site",
  name: "Test project",
  url: "https://example.com",
  description: null,
  logo_url: null,
  resource_urls: [],
  user_id: "test-user",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  settings: { id: "test-settings", site_id: "test-site", about: "Company profile", goals: existingGoals, swot: existingSwot },
}
let mockSite: Site
let mockLoading: boolean
const mockUpdateSettings = jest.fn()
const mockTranslate = jest.fn((key: string) => localeMessages.en[key] || "")

function setQuery(query: string) {
  jest.mocked(useSearchParams).mockReturnValue(new ReadonlyURLSearchParams(query))
}

function saveButton(id: string) {
  return within(document.getElementById(id)!).getByRole("button", { name: "Save" })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockTranslate.mockImplementation(key => localeMessages.en[key] || "")
  mockSite = initialSite
  mockLoading = false
  mockUpdateSettings.mockResolvedValue(undefined)
  window.history.replaceState(null, "", "/context")
})

afterEach(() => window.history.replaceState(null, "", "/"))

it.each([
  ["goals", "Business Goals", "Quarter Goals", "goals-quarterly", "Launch a pilot", "Strengths"],
  ["swot", "SWOT Analysis", "Strengths", "swot-strengths", "Experienced team", "Quarter Goals"],
])("shows the saved %s, its own quick links and no fields from the other tab", (tab, label, field, id, value, otherField) => {
  setQuery(`tab=${tab}`)
  render(<ContextPage />)

  expect(screen.getByRole("tab", { name: label, selected: true })).toBeInTheDocument()
  expect(screen.getByRole("tabpanel", { name: label })).toContainElement(screen.getByRole("textbox", { name: field }))
  expect(screen.getAllByRole("textbox")).toHaveLength(4)
  expect(screen.getByRole("textbox", { name: field })).toHaveValue(value)
  expect(screen.queryByRole("textbox", { name: otherField })).not.toBeInTheDocument()
  expect(screen.getByRole("link", { name: field })).toHaveAttribute("href", `#${id}`)
  expect(screen.queryByRole("link", { name: otherField })).not.toBeInTheDocument()
})

it("updates the tab URL while preserving other search parameters and responds to a new URL", () => {
  setQuery("sort=newest")
  const { rerender } = render(<ContextPage />)
  fireEvent.mouseDown(screen.getByRole("tab", { name: "SWOT Analysis" }), { button: 0, ctrlKey: false })
  expect(window.location.search).toBe("?sort=newest&tab=swot")
  setQuery(window.location.search)
  rerender(<ContextPage />)
  expect(screen.getByRole("tab", { name: "SWOT Analysis", selected: true })).toBeInTheDocument()
})

it("keeps drafts across tab changes and writes only the chosen settings field", async () => {
  setQuery("tab=swot")
  const { rerender } = render(<ContextPage />)
  fireEvent.change(screen.getByRole("textbox", { name: "Strengths" }), { target: { value: "New SWOT draft" } })

  setQuery("tab=goals")
  rerender(<ContextPage />)
  fireEvent.change(screen.getByRole("textbox", { name: "Quarter Goals" }), { target: { value: "Updated goal" } })
  expect(saveButton("goals-yearly")).toBeDisabled()
  fireEvent.click(saveButton("goals-quarterly"))
  await waitFor(() => expect(saveButton("goals-quarterly")).toBeDisabled())
  expect(mockUpdateSettings).toHaveBeenNthCalledWith(1, "test-site", { goals: { ...existingGoals, quarterly: "Updated goal" } })

  setQuery("tab=swot")
  rerender(<ContextPage />)
  expect(screen.getByRole("textbox", { name: "Strengths" })).toHaveValue("New SWOT draft")
  fireEvent.click(saveButton("swot-strengths"))
  await waitFor(() => expect(saveButton("swot-strengths")).toBeDisabled())
  expect(mockUpdateSettings).toHaveBeenNthCalledWith(2, "test-site", { swot: { ...existingSwot, strengths: "New SWOT draft" } })
})

it("hydrates visual references on Branding and saves their removal without touching text or site identity", async () => {
  const icon = "00000000-0000-4000-8000-000000000001.webp"
  mockSite = { ...initialSite, settings: { ...initialSite.settings, branding: { visual_references: { icon }, brand_essence: "Keep this" } } }
  setQuery("tab=branding")
  const { rerender } = render(<ContextPage />)
  expect(screen.getByRole("link", { name: "Visual References" })).toHaveAttribute("href", "#brand-visual-references")
  fireEvent.click(screen.getByRole("button", { name: "Remove icon" }))
  setQuery("tab=marketing")
  rerender(<ContextPage />)
  expect(screen.queryByRole("heading", { name: "Brand visual references" })).toBeNull()
  setQuery("tab=branding")
  rerender(<ContextPage />)
  fireEvent.click(screen.getByRole("button", { name: "Save visual references" }))
  await waitFor(() => expect(mockUpdateSettings).toHaveBeenCalledWith(mockSite.id, { branding: { visual_references: {} } }))
  expect(await screen.findByText("Visual references saved.")).toBeVisible()
})

it("keeps the editor dirty after an unsuccessful save and resets drafts on a project switch", async () => {
  setQuery("tab=goals")
  mockUpdateSettings.mockRejectedValueOnce(new Error("Write failed"))
  const { rerender } = render(<ContextPage />)
  fireEvent.change(screen.getByRole("textbox", { name: "Quarter Goals" }), { target: { value: "Unsaved goal" } })
  fireEvent.click(saveButton("goals-quarterly"))

  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save changes"))
  expect(toast.success).not.toHaveBeenCalled()
  expect(saveButton("goals-quarterly")).toBeEnabled()
  expect(screen.getByRole("textbox", { name: "Quarter Goals" })).toHaveValue("Unsaved goal")

  mockSite = { ...initialSite, id: "second-site", settings: undefined }
  rerender(<ContextPage />)
  expect(screen.getByRole("textbox", { name: "Quarter Goals" })).toHaveValue("")
})

it("shows localized strategy tabs during loading, without the old Company tab", () => {
  mockTranslate.mockImplementation(key => localeMessages.es[key] || "")
  mockLoading = true
  setQuery("tab=swot")
  const { container } = render(<ContextPage />)
  expect(screen.getByRole("tab", { name: "Análisis FODA", selected: true })).toBeInTheDocument()
  expect(screen.getByRole("tab", { name: "Objetivos del negocio" })).toBeInTheDocument()
  expect(screen.queryByRole("tab", { name: "Empresa" })).not.toBeInTheDocument()
  expect(container.querySelectorAll('[data-context-section^="swot-"]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-context-section^="goals-"]')).toHaveLength(0)
})

it("removes the moved cards from Company's quick navigation", () => {
  expect(getCompanySections(mockTranslate).map(({ id }) => id)).toEqual([
    "company-profile", "office-locations", "service-available-restrictions", "service-exclusions-addresses", "business-hours",
  ])
})