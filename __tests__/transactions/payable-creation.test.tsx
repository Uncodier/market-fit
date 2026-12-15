import "@testing-library/jest-dom"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { CreateExpenseDialog } from "@/app/transactions/components/CreateExpenseDialog"
import { createExpense } from "@/app/transactions/actions"
import { randomUUID } from "node:crypto"

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))
const mockSite = { id: "site", settings: { currency: "USD" } }
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
let mockCanInsert = true
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => ({
  siteId: "site", capabilities: {}, can: (cmd: string) => cmd === "insert" ? mockCanInsert : true,
}) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ isReady: true, canAccessNavKey: () => true }) }))
jest.mock("@/app/transactions/actions", () => ({ createExpense: jest.fn(), updateExpense: jest.fn() }))
jest.mock("@/app/accounting/chart", () => ({ getActiveExpenseAccounts: async () => [] }))
jest.mock("@/app/accounting/ensure", () => ({}))
jest.mock("@/app/inventory/actions", () => ({ listLocations: async () => ({ data: [] }) }))
jest.mock("@/app/catalog/actions", () => ({ listCatalogItems: async () => ({}), listCatalogCategories: async () => ({}) }))
jest.mock("@/app/leads/actions", () => ({ getLeads: async () => ({}) }))
jest.mock("@/app/commerce/resolve-relation", () => ({ resolveRelationId: async () => ({ id: null }) }))
jest.mock("@/app/components/finance/DueDateField", () => ({ DueDateField: ({ value, onChange }: {
  value: string; onChange: (date: string) => void
}) => <input type="date" aria-label="Due date" value={value} onChange={e => onChange(e.target.value)} /> }))
jest.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: (table: string) => ({ select: () =>
  table === "companies" ? { order() { return this }, limit() { return this }, ilike() { return this },
    abortSignal: async () => ({ data: [{ id: "supplier-id", name: "Office Supply" }] }) } :
    { eq: () => ({ order: async () => ({ data: [] }) }) },
}) }) }))

function setup() {
  const props = { siteId: "site", allowPayable: true, open: true, onOpenChange: jest.fn(), onSuccess: jest.fn() }
  render(<CreateExpenseDialog {...props} />)
  fireEvent.change(screen.getByRole("spinbutton", { name: "Amount" }), { target: { value: "34.50" } })
  return props
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Save" }))
beforeAll(() => {
  Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true })
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})
beforeEach(() => {
  jest.clearAllMocks(); mockCanInsert = true
  jest.mocked(createExpense).mockResolvedValue({ data: { id: "test" }, error: null })
})

it("keeps a normal expense outside accounts payable by default", async () => {
  setup()
  expect(screen.getByRole("checkbox", { name: "Record as payable" })).not.toBeChecked()
  submit()
  await waitFor(() => expect(createExpense).toHaveBeenCalledTimes(1))
  expect(jest.mocked(createExpense).mock.calls[0][0]).not.toHaveProperty("payable")
})

it("requires an existing company, reuses the creation key on retry, and signals AP only on success", async () => {
  const apRefresh = jest.fn(); window.addEventListener("expense:payables-changed", apRefresh)
  try {
    const { onSuccess } = setup()
    fireEvent.click(screen.getByRole("checkbox", { name: "Record as payable" }))
    submit()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Choose a supplier"))
    expect(createExpense).not.toHaveBeenCalled()
    fireEvent.focus(screen.getByLabelText("Supplier company (required)"))
    fireEvent.click(await screen.findByRole("option", { name: "Office Supply" }))
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2000-01-01" } })
    submit(); expect(toast.error).toHaveBeenCalledWith("Due date cannot precede the expense date.")
    expect(createExpense).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2099-01-31" } })
    jest.mocked(createExpense).mockResolvedValueOnce({ data: null, error: "Retry" })
    submit(); await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Retry"))
    expect(apRefresh).not.toHaveBeenCalled()
    submit(); await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    const [first, second] = jest.mocked(createExpense).mock.calls
    expect(first[0]).toMatchObject({ amount: 34.5, siteId: "site", payable: { dueDate: "2099-01-31", vendorCompanyId: "supplier-id", requestId: expect.any(String) } })
    expect(second[0]).toEqual(first[0]); expect(apRefresh).toHaveBeenCalledWith(expect.objectContaining({ detail: { siteId: "site" } }))
  } finally { window.removeEventListener("expense:payables-changed", apRefresh) }
})

it("does not offer designation without insert permission", async () => {
  mockCanInsert = false; setup()
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Record as payable" })).not.toBeInTheDocument())
})