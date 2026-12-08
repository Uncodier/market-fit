import { fireEvent, render, screen } from "@testing-library/react"
import AssetsPage from "@/app/assets/page"
import { UploadAssetDialog } from "@/app/components/upload-asset-dialog"
import { localeMessages } from "@/app/context/locale-catalog"

let mockLoadingSite = true

jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => ({ currentSite: { id: "site" }, isLoading: mockLoadingSite }),
}))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => localeMessages.es[key] ?? key }),
}))
jest.mock("@/app/components/ui/sticky-header", () => ({
  StickyHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
}))
jest.mock("@/app/assets/actions", () => ({}))
jest.mock("@/app/assets/components/AssetsTabBody", () => ({ AssetsTabBody: () => null }))
jest.mock("swr", () => ({ __esModule: true, default: () => ({ data: [] }) }))

it("keeps the filters and view switcher together when files finish loading", () => {
  mockLoadingSite = true
  const { rerender } = render(<AssetsPage />)
  const row = screen.getByRole("banner").firstElementChild
  const tabs = screen.getByRole("tablist")
  const trigger = screen.getByRole("button", { name: "Grid view" })

  expect(row).toHaveClass("flex", "items-center")
  expect(row?.children[0]).toContainElement(tabs)
  expect(row?.children[1]).toContainElement(trigger)
  expect(screen.getByRole("button", { name: "Filtros" })).toBeVisible()
  expect(screen.getByRole("tab", { name: "Todos los archivos", selected: true })).toBeVisible()

  mockLoadingSite = false
  rerender(<AssetsPage />)
  expect(screen.getByRole("tablist")).toBe(tabs)
  expect(screen.getByRole("button", { name: "Grid view" })).toBe(trigger)
  fireEvent.keyDown(trigger, { key: "ArrowDown" })
  expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true")
  fireEvent.click(screen.getByRole("button", { name: "List view" }))
  expect(screen.getByRole("button", { name: "List view", pressed: true })).toBeVisible()
})

it.each([["es", "Archivos", "Subir archivo"], ["en", "Files", "Upload File"]] as const)(
  "uses the same file terminology in workspace navigation and Purchases (%s)",
  (locale, title, uploadLabel) => {
    const messages = localeMessages[locale]
    expect(messages["layout.sidebar.assets"]).toBe(title)
    expect(messages["layout.nav.assets.title"]).toBe(title)
    expect(messages["layout.sidebar.purchasesLibrary"]).toBe(title)
    expect(messages["assets.upload.action"]).toBe(uploadLabel)
  },
)

it("uses the file terminology in the upload button and dialog", () => {
  const onUploadAsset = jest.fn().mockResolvedValue(undefined)
  render(<UploadAssetDialog onUploadAsset={onUploadAsset} />)
  fireEvent.click(screen.getByRole("button", { name: "Subir archivo" }))
  expect(screen.getByRole("dialog", { name: "Subir un archivo nuevo" })).toBeVisible()
  expect(screen.getByRole("button", { name: "Subir archivo" })).toBeDisabled()
  expect(onUploadAsset).not.toHaveBeenCalled()
})