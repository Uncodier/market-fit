import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { CreatePurchaseDialog } from "@/app/bills/components/CreatePurchaseDialog"
import { listCatalogItems } from "@/app/catalog/actions"
import { findOrCreateCompany, getCompanies } from "@/app/companies/actions"
import { listLocations } from "@/app/inventory/actions"
import { createPurchase, updatePurchase } from "@/app/purchases/actions"
import type { Purchase } from "@/app/types"

jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }))
jest.mock("@/app/catalog/actions", () => ({ listCatalogItems: jest.fn() }))
jest.mock("@/app/companies/actions", () => ({ findOrCreateCompany: jest.fn(), getCompanies: jest.fn() }))
jest.mock("@/app/inventory/actions", () => ({ listLocations: jest.fn() }))
jest.mock("@/app/purchases/actions", () => ({ createPurchase: jest.fn(), updatePurchase: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/components/dashboard/campaign-revenue-donut", () => ({ formatCurrency: String }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({
    t: (key: string, params?: { name: string }) => {
      const messages = jest.requireActual<Record<string, string>>("@/app/context/locales/en.json")
      return params ? messages[key]?.replace("{{name}}", params.name) : messages[key]
    },
  }),
}))

const date = "2026-04-29"
const existingCompany = { id: "existing", name: "Existing supplier", created_at: date, updated_at: date }
const newCompany = { id: "new", name: "New supplier", created_at: date, updated_at: date }
const purchase: Purchase = {
  id: "bill", siteId: "site", title: "Test bill", status: "pending", amount: 10, amountDue: 10,
  currency: "USD", payments: [], purchaseDate: date, accountingState: "pending", stockReceived: false,
  vendorCompanyId: existingCompany.id, createdAt: date, updatedAt: date,
  items: [{ id: "line", purchaseId: "bill", siteId: "site", name: "Widget", quantity: 1, unitCost: 10, subtotal: 10 }],
}

beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(getCompanies).mockResolvedValue({ companies: [existingCompany], error: null })
  jest.mocked(listCatalogItems).mockResolvedValue({ data: [], count: 0 })
  jest.mocked(listLocations).mockResolvedValue({ data: [] })
  jest.mocked(findOrCreateCompany).mockResolvedValue({ company: newCompany, error: null })
  jest.mocked(createPurchase).mockResolvedValue({ purchase, error: null })
  jest.mocked(updatePurchase).mockResolvedValue({ purchase, error: null })
})

async function show(purchaseToEdit?: Purchase) {
  const onOpenChange = jest.fn()
  await act(async () => render(<CreatePurchaseDialog open onOpenChange={onOpenChange} purchaseToEdit={purchaseToEdit} />))
  if (!purchaseToEdit) fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Widget" } })
  return onOpenChange
}

function selectNewCompany() {
  fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: `  ${newCompany.name}  ` } })
  fireEvent.click(screen.getByText(`Create company "${newCompany.name}"`))
}

it("searches and links an existing company without attempting creation", async () => {
  await show()
  fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: existingCompany.name } })
  expect(screen.queryByText(`Create company "${existingCompany.name}"`)).not.toBeInTheDocument()
  fireEvent.click(screen.getByText(existingCompany.name))
  fireEvent.click(screen.getByRole("button", { name: "Create bill" }))
  await waitFor(() => expect(createPurchase).toHaveBeenCalledWith(expect.objectContaining({ vendorCompanyId: existingCompany.id })))
  expect(findOrCreateCompany).not.toHaveBeenCalled()
})

it("creates a new vendor only on submit and links its returned company ID", async () => {
  const onOpenChange = await show()
  selectNewCompany()
  expect(screen.getByLabelText("Vendor")).toHaveValue(newCompany.name)
  expect(findOrCreateCompany).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Create bill" }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(findOrCreateCompany).toHaveBeenCalledWith(newCompany.name)
  expect(createPurchase).toHaveBeenCalledWith(expect.objectContaining({ vendorCompanyId: newCompany.id }))
})

it("lets an existing bill clear its vendor or replace it with a new company", async () => {
  await show(purchase)
  expect(screen.getByLabelText("Vendor")).toHaveValue(existingCompany.name)
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }))
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
  await waitFor(() => expect(updatePurchase).toHaveBeenCalledWith(expect.objectContaining({ id: purchase.id, vendorCompanyId: null })))
  expect(findOrCreateCompany).not.toHaveBeenCalled()

  selectNewCompany()
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
  await waitFor(() => expect(updatePurchase).toHaveBeenLastCalledWith(expect.objectContaining({ id: purchase.id, vendorCompanyId: newCompany.id })))
})

it("keeps the draft open and does not save the bill when company creation fails", async () => {
  jest.mocked(findOrCreateCompany).mockResolvedValueOnce({ company: null, error: "Company unavailable" })
  const onOpenChange = await show()
  selectNewCompany()
  fireEvent.click(screen.getByRole("button", { name: "Create bill" }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not find or create the vendor company"))
  expect(createPurchase).not.toHaveBeenCalled()
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByLabelText("Vendor")).toHaveValue(newCompany.name)
})