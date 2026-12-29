import React from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import CatalogItemDetail from "@/app/catalog/[id]/page"
import { deleteCatalogItem, getCatalogItem, unarchiveCatalogItem, upsertCatalogItem, updateCatalogAvailability } from "@/app/catalog/actions"
import { updateCatalogDetail } from "@/app/catalog/detail-actions"
import { cloneCatalogItem } from "@/app/catalog/clone-action"
import { marketplaceItem } from "../marketplace/catalog-fixture"
import type { CatalogItem } from "@/app/types"

const mockSite = { id: "seller-one" }
const mockPush = jest.fn()
const item: CatalogItem = { ...marketplaceItem("Mug"), sku: "M-01", category_id: "cat" }

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => "/catalog/Mug", useSearchParams: () => new URLSearchParams() }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ isReady: true, canAccessNavKey: () => true }) }))
jest.mock("@/app/catalog/clone-action", () => ({ cloneCatalogItem: jest.fn() }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
jest.mock("@/app/catalog/actions", () => ({
  updateCatalogAvailability: jest.fn(),
  getCatalogItem: jest.fn(), upsertCatalogItem: jest.fn(), deleteCatalogItem: jest.fn(), unarchiveCatalogItem: jest.fn(),
  listCatalogCategories: async () => ({ data: [{ id: "cat", name: "Kitchen" }] }),
}))
jest.mock("@/app/catalog/detail-actions", () => ({ updateCatalogDetail: jest.fn() }))
jest.mock("@/app/commerce/resolve-relation", () => ({ resolveRelationId: async () => ({ id: "cat" }) }))
jest.mock("@/app/context/LayoutContext", () => ({ useLayout: () => ({ sidebarWidth: 256 }) }))
jest.mock("@/app/hooks/use-command-k", () => ({ useCommandK: () => undefined }))
jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: () => false }))
jest.mock("@/app/catalog/tax-actions", () => ({
  listTaxes: async () => ({ data: [{ id: "tax", name: "VAT", rate: 16 }] }),
  getCatalogItemTaxes: async () => ({ data: [{ id: "link", tax_id: "tax" }] }),
}))
jest.mock("@/app/catalog/components/ReservationScheduleCard", () => ({ ReservationScheduleCard: () => null }))
jest.mock("@/app/catalog/components/ProductDeliveryOptionsCard", () => ({ ProductDeliveryOptionsCard: () => null }))
jest.mock("@/app/catalog/components/ProductPaymentOptionsCard", () => ({ ProductPaymentOptionsCard: () => null }))
jest.mock("@/app/catalog/components/ItemSpecsEditor", () => ({ ItemSpecsEditor: () => null }))
jest.mock("@/app/catalog/components/ProductInventoryCard", () => ({ ProductInventoryCard: () => null }))
jest.mock("@/app/catalog/components/ProductDownloadableFilesCard", () => ({ ProductDownloadableFilesCard: () => null }))
jest.mock("@/app/catalog/components/ModifiersTab", () => ({ ModifiersTab: () => null }))
jest.mock("@/app/catalog/components/PlanItemsTab", () => ({ PlanItemsTab: () => null }))
jest.mock("@/app/catalog/components/PassRedeemableItemsTab", () => ({ PassRedeemableItemsTab: () => null }))
jest.mock("@/app/catalog/procurement/ProcurementTab", () => ({ ProcurementTab: () => null }))
jest.mock("@/app/catalog/components/VariantsCard", () => ({
  VariantsCard: ({ item, onUpdate }: { item: CatalogItem; onUpdate: (row: CatalogItem) => void }) => (
    <button onClick={() => onUpdate({ ...item, is_purchasable: false })}>Update variants</button>
  ),
}))

async function openDetail(overrides: Partial<CatalogItem> = {}) {
  jest.clearAllMocks()
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({
    availableCurrencies: ["USD"], rows: Array.from({ length: 12 }, (_, index) => ({
      id: `line-${index}`, orderId: `order-${index}`, orderNumber: `SO-${index}`, itemName: "Ceramic mug",
      date: "2026-12-20T12:00:00Z", currency: "USD", source: "pos", status: "paid", quantity: 2, revenue: 20,
    })),
  }) } as Response)
  jest.mocked(updateCatalogDetail).mockImplementation(async (_, __, patch) => ({ data: { ...patch, updated_at: item.updated_at } }))
  jest.mocked(getCatalogItem).mockResolvedValue({ data: { ...item, ...overrides } })
  await act(async () => { render(<CatalogItemDetail params={Promise.resolve({ id: item.id })} />) })
  return within(await screen.findByRole("complementary", { name: "About this item" }))
}

it("opens on channels with sales below, and keeps details independent of the main tabs", async () => {
  const aside = await openDetail({ is_marketplace_listed: true })
  const tabs = within(screen.getByRole("tablist", { name: "Catalog sections" })).getAllByRole("tab")
  expect(tabs.slice(0, 2).map(tab => tab.textContent)).toEqual(["Channels", "Inventory"])
  expect(screen.queryByRole("tab", { name: "Sales" })).not.toBeInTheDocument()
  expect(tabs[0]).toHaveAttribute("aria-selected", "true")
  expect(screen.queryByRole("tab", { name: "Details" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Details" })).not.toBeInTheDocument()
  expect(screen.getByRole("switch", { name: "Available in POS" })).toBeChecked()
  expect(screen.getByRole("table", { name: "Sales history" })).toBeInTheDocument()
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "90 days" })) })
  fireEvent.click(within(screen.getByRole("navigation", { name: "Sales pages" })).getByRole("button", { name: "2" }))
  expect(aside.getByText("Availability")).toBeInTheDocument()
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Pricing" }))
  expect(await aside.findByRole("switch", { name: "VAT" })).toBeChecked()
  fireEvent.mouseDown(tabs[1])
  expect(screen.queryByRole("switch", { name: "Available in POS" })).not.toBeInTheDocument()
  expect(screen.queryByRole("table", { name: "Sales history" })).not.toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole("button", { name: "More item actions" }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sales history" }))
  await waitFor(() => expect(screen.getByRole("region", { name: "Sales history" })).toHaveFocus())
  expect(tabs[0]).toHaveAttribute("aria-selected", "true")
  expect(screen.getByRole("button", { name: "90 days" })).toHaveAttribute("aria-pressed", "true")
  expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(aside.getByRole("switch", { name: "VAT" })).toBeChecked()
})

it("publishes Shop and Marketplace independently of POS and other channel drafts", async () => {
  await openDetail({ is_shop_listed: false, is_marketplace_listed: false })
  const listing = screen.getByRole("switch", { name: "Marketplace" })
  const shop = screen.getByRole("switch", { name: "Shop" })
  expect(listing).not.toBeChecked()
  fireEvent.click(screen.getByRole("switch", { name: "Recurring Subscription" }))
  await act(async () => { fireEvent.click(shop) })
  expect(updateCatalogDetail).toHaveBeenLastCalledWith(mockSite.id, item.id, { is_shop_listed: true })
  expect(listing).not.toBeChecked()
  expect(screen.getByRole("link", { name: "View public URL" })).toHaveAttribute("href", `${window.location.origin}/shop/seller-one/Mug`)
  await act(async () => { fireEvent.click(listing) })
  expect(updateCatalogDetail).toHaveBeenCalledWith(mockSite.id, item.id, { is_marketplace_listed: true })
  expect(listing).toBeChecked()
  expect(shop).toBeChecked()
  expect(screen.getByRole("link", { name: "View Marketplace" })).toBeInTheDocument()
  const pos = screen.getByRole("switch", { name: "Available in POS" })
  await act(async () => { fireEvent.click(pos) })
  expect(updateCatalogDetail).toHaveBeenLastCalledWith(mockSite.id, item.id, { is_pos_available: false })
  expect(pos).not.toBeChecked()
  expect(listing).toBeChecked()
  expect(screen.getByRole("switch", { name: "Recurring Subscription" })).toBeChecked()
  expect(upsertCatalogItem).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(shop) })
  expect(listing).toBeChecked()
  expect(screen.getByRole("link", { name: "View public URL" })).toHaveAttribute("href", `${window.location.origin}/marketplace/Mug`)
  await act(async () => { fireEvent.click(listing) })
  expect(screen.queryByRole("link", { name: "View public URL" })).not.toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Marketplace" }))
  expect(screen.queryByRole("switch", { name: /Marketplace/i })).not.toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Save Listing" })).not.toBeInTheDocument()
})

it("keeps publication unchanged after a failed save", async () => {
  await openDetail({ is_marketplace_listed: false })
  jest.mocked(updateCatalogDetail).mockResolvedValueOnce({ error: "Denied" })
  const listing = screen.getByRole("switch", { name: "Marketplace" })
  await act(async () => { fireEvent.click(listing) })
  expect(listing).not.toBeChecked()
  expect(listing).toBeEnabled()
})

it("identifies listings inherited from a parent instead of pretending to unpublish a variant", async () => {
  await openDetail({ parent_id: "parent", parent: { name: "Cups", site_id: item.site_id, status: "active", is_marketplace_listed: true } })
  const listing = screen.getByRole("switch", { name: "Marketplace" })
  expect(screen.getByRole("switch", { name: "Shop" })).toBeEnabled()
  expect(screen.getByRole("switch", { name: "Shop" })).not.toBeChecked()
  expect(listing).toBeChecked()
  expect(listing).toBeDisabled()
  expect(listing).toHaveAccessibleDescription(/parent item/)
})

it("edits, saves and clears product attributes without changing media or other settings", async () => {
  const metadata = { attributes: { material: "Glass", weight: "300 g" }, hashtags: ["kitchen"] }
  const aside = await openDetail({ metadata })
  const material = aside.getByRole("textbox", { name: "Material" })
  expect(material).toBeEnabled()
  fireEvent.change(material, { target: { value: "Ceramic" } })
  expect(material).toHaveValue("Ceramic")
  expect(aside.getByLabelText("Weight")).toHaveValue("300 g")
  jest.mocked(upsertCatalogItem).mockResolvedValue({ data: item })
  await act(async () => { fireEvent.click(aside.getByRole("button", { name: "Save product attributes" })) })
  expect(upsertCatalogItem).toHaveBeenCalledWith({ id: item.id, site_id: mockSite.id,
    metadata: { ...metadata, attributes: { material: "Ceramic", weight: "300 g" } } })
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Media" }))
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Info" }))
  expect(aside.getByLabelText("Material")).toHaveValue("Ceramic")
  const weight = aside.getByLabelText("Weight")
  fireEvent.change(weight, { target: { value: "" } })
  await act(async () => { fireEvent.keyDown(weight, { key: "Enter" }) })
  expect(upsertCatalogItem).toHaveBeenLastCalledWith({ id: item.id, site_id: mockSite.id,
    metadata: { ...metadata, attributes: { material: "Ceramic" } } })
})

it("opens Info without a Details button and keeps attribute drafts until explicitly cancelled", async () => {
  const aside = await openDetail({ kind: "service", metadata: { attributes: { duration: "1 hour" } } })
  fireEvent.click(aside.getByRole("tab", { name: "Info" }))
  const duration = aside.getByLabelText("Duration")
  expect(duration).toHaveValue("1 hour")
  fireEvent.change(duration, { target: { value: "30 min" } })
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Pricing" }))
  await aside.findByRole("switch", { name: "VAT" })
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Info" }))
  expect(aside.getByLabelText("Duration")).toHaveValue("30 min")
  fireEvent.keyDown(aside.getByLabelText("Duration"), { key: "Escape" })
  expect(aside.getByLabelText("Duration")).toHaveValue("1 hour")
  expect(upsertCatalogItem).not.toHaveBeenCalled()
  fireEvent.click(aside.getByRole("button", { name: "Collapse item information" }))
  expect(aside.queryByRole("button", { name: "Collapse item information" })).not.toBeInTheDocument()
})

it("offers the saved public URL, clipboard and per-item ledger from the header", async () => {
  await openDetail({ is_marketplace_listed: true })
  const header = within(screen.getByRole("banner"))
  const link = header.getByRole("link", { name: "View public URL" })
  expect(link).toHaveAttribute("href", `${window.location.origin}/marketplace/Mug`)
  expect(link).toHaveAttribute("target", "_blank")
  expect(header.getByRole("link", { name: "Inventory movements" })).toHaveAttribute("href", "/inventory/movements?itemId=Mug")
  const writeText = jest.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
  fireEvent.keyDown(header.getByRole("button", { name: "More item actions" }), { key: "Enter" })
  const copy = await screen.findByRole("menuitem", { name: "Copy public URL" })
  await act(async () => { fireEvent.click(copy) })
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/marketplace/Mug`)
})

it("lets an unlisted item open listing settings and clone from saved data", async () => {
  await openDetail({ is_marketplace_listed: false })
  expect(screen.queryByRole("link", { name: "View public URL" })).not.toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Inventory" }))
  fireEvent.click(screen.getByRole("button", { name: "Manage listing" }))
  expect(screen.getByRole("tab", { name: "Channels" })).toHaveAttribute("aria-selected", "true")
  fireEvent.click(screen.getByRole("button", { name: "Clone" }))
  const dialog = within(screen.getByRole("dialog"))
  expect(dialog.getByLabelText("New item name")).toHaveValue("Copy of Mug")
  fireEvent.change(dialog.getByLabelText("New item name"), { target: { value: "New cup" } })
  expect(cloneCatalogItem).not.toHaveBeenCalled()
  jest.mocked(cloneCatalogItem).mockResolvedValue({ id: "copy" })
  await act(async () => { fireEvent.click(dialog.getByRole("button", { name: "Clone item" })) })
  expect(cloneCatalogItem).toHaveBeenCalledWith({ siteId: mockSite.id, itemId: item.id, name: "New cup" })
  expect(mockPush).toHaveBeenCalledWith("/catalog/copy")
})

it("edits only the confirmed field and keeps the sidebar available across sections", async () => {
  const aside = await openDetail()
  expect(aside.getByText("$10.00")).toBeInTheDocument()
  expect(aside.getByText("M-01")).toBeInTheDocument()
  expect(screen.getByText("Physical Product · Kitchen")).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument()
  fireEvent.click(aside.getByText("Mug"))
  fireEvent.change(aside.getByLabelText("Name"), { target: { value: "Coffee mug" } })
  expect(aside.getByRole("button", { name: "Save name" })).toBeEnabled()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Variants" }))
  fireEvent.click(screen.getByRole("button", { name: "Update variants" }))
  expect(updateCatalogDetail).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(aside.getByRole("button", { name: "Save name" })) })
  expect(screen.getByRole("heading", { name: "Coffee mug" })).toBeInTheDocument()
  expect(aside.getByText("Coffee mug")).toBeInTheDocument()
  expect(updateCatalogDetail).toHaveBeenCalledWith(mockSite.id, item.id, { name: "Coffee mug" })
  expect(upsertCatalogItem).not.toHaveBeenCalled()
})

it("cancels with Escape, displays empty fields and commits the header on blur", async () => {
  const aside = await openDetail()
  fireEvent.click(aside.getByRole("button", { name: /Show 1 empty field/ }))
  expect(aside.getByText("Description")).toBeInTheDocument()
  fireEvent.click(aside.getByText("M-01"))
  fireEvent.change(aside.getByLabelText("SKU"), { target: { value: "Other" } })
  fireEvent.keyDown(aside.getByLabelText("SKU"), { key: "Escape" })
  expect(aside.getByText("M-01")).toBeInTheDocument()
  expect(updateCatalogDetail).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Mug" }))
  const name = screen.getByLabelText("Item name")
  fireEvent.change(name, { target: { value: "Tea cup" } })
  await act(async () => { fireEvent.keyDown(name, { key: "Enter" }) })
  expect(updateCatalogDetail).toHaveBeenCalledTimes(1)
  expect(aside.getByText("Tea cup")).toBeInTheDocument()
})

it("commits a zero price inline and keeps the media panel independent", async () => {
  const aside = await openDetail()
  fireEvent.click(aside.getByRole("button", { name: "$10.00" }))
  expect(aside.getByRole("tab", { name: "Pricing" })).toHaveAttribute("aria-selected", "true")
  fireEvent.click(within(screen.getByRole("region", { name: "Pricing" })).getByText("$10.00"))
  fireEvent.change(screen.getByLabelText("Sale Price"), { target: { value: "0" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save sale price" })) })
  expect(updateCatalogDetail).toHaveBeenCalledWith(mockSite.id, item.id, { target_sale_price: 0 })
  expect(aside.getByRole("button", { name: "$0.00" })).toBeInTheDocument()
  fireEvent.mouseDown(aside.getByRole("tab", { name: "Media" }))
  expect(screen.getByRole("tab", { name: "Channels" })).toHaveAttribute("aria-selected", "true")
  expect(aside.getByRole("tabpanel", { name: "Media" })).toBeInTheDocument()
})

it("shows quote pricing and asks for confirmation before archiving from the header", async () => {
  const aside = await openDetail({ is_dynamic_price: true })
  expect(aside.getByText("Quote")).toBeInTheDocument()
  const status = within(screen.getByRole("group", { name: "Catalog status" }))
  expect(status.getAllByRole("button", { name: "Available" })[0]).toHaveAttribute("aria-current", "step")
  fireEvent.click(status.getByRole("button", { name: "Archived" }))
  const dialog = within(screen.getByRole("alertdialog"))
  expect(deleteCatalogItem).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }))
  expect(deleteCatalogItem).not.toHaveBeenCalled()
  jest.mocked(deleteCatalogItem).mockResolvedValue({ success: true })
  fireEvent.click(status.getByRole("button", { name: "Archived" }))
  await act(async () => {
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Archive Product" }))
  })
  expect(deleteCatalogItem).toHaveBeenCalledWith(mockSite.id, item.id)
})

it("respects archived status and restores manual availability in the header", async () => {
  jest.mocked(unarchiveCatalogItem).mockResolvedValue({ success: true })
  await openDetail({ status: "archived", availability_mode: "manual", availability_status: "sold_out" })
  const status = within(screen.getByRole("group", { name: "Catalog status" }))
  expect(status.getAllByRole("button", { name: "Archived" })[0]).toHaveAttribute("aria-current", "step")
  await act(async () => { fireEvent.click(status.getByRole("button", { name: "Active" })) })
  expect(unarchiveCatalogItem).toHaveBeenCalledWith(mockSite.id, item.id)
  expect(updateCatalogAvailability).not.toHaveBeenCalled()
  expect(within(screen.getByRole("banner")).getByText("Sold Out")).toBeInTheDocument()
})

it("persists inventory tracking separately without claiming stock availability", async () => {
  jest.mocked(updateCatalogAvailability).mockResolvedValue({ data: { ...item, track_inventory: true }, variants: [] })
  await openDetail({ availability_mode: "inventory" })
  const toggle = screen.getByRole("switch", { name: "Track inventory levels" })
  await act(async () => { fireEvent.click(toggle) })
  expect(toggle).toBeChecked()
  expect(updateCatalogAvailability).toHaveBeenCalledWith(mockSite.id, item.id, { track_inventory: true })
  expect(screen.queryByRole("button", { name: "Available" })).not.toBeInTheDocument()
})

it("shows contextual controls only for modified groups and saves one group without the other", async () => {
  await openDetail({ availability_mode: "inventory", metadata: { delivery_options: ["pickup"] } })
  expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("switch", { name: "Show buyers" }))
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Media" }))
  fireEvent.click(screen.getByRole("button", { name: "Add Hashtag" }))
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Info" }))
  jest.mocked(upsertCatalogItem).mockResolvedValue({ data: { ...item, metadata: { show_buyers: true } } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save storefront display" })) })
  expect(upsertCatalogItem).toHaveBeenCalledWith({
    id: item.id, site_id: mockSite.id, metadata: { delivery_options: ["pickup"], show_buyers: true },
  })
  expect(screen.queryByRole("button", { name: "Save storefront display" })).not.toBeInTheDocument()
  expect(screen.getByRole("switch", { name: "Show buyers" })).toBeChecked()
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Media" }))
  fireEvent.click(screen.getByRole("button", { name: /Cancel rich details/i }))
  expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument()
})

it("keeps the original item visible if a field cannot be saved and permits a retry", async () => {
  const aside = await openDetail()
  jest.mocked(updateCatalogDetail).mockResolvedValueOnce({ error: "Could not update item" })
  fireEvent.click(screen.getByRole("button", { name: "Mug" }))
  const input = screen.getByLabelText("Item name")
  fireEvent.change(input, { target: { value: "New name" } })
  await act(async () => { fireEvent.blur(input) })
  expect(aside.getByText("Mug")).toBeInTheDocument()
  expect(input).toHaveValue("New name")
  await act(async () => { fireEvent.blur(input) })
  expect(aside.getByText("New name")).toBeInTheDocument()
})