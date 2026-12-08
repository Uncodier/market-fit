import "@testing-library/jest-dom"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { randomUUID } from "node:crypto"
import ExpenseDetailPage from "@/app/transactions/[id]/page"
import { getExpenseById } from "@/app/transactions/actions"
import { settleExpensePayable } from "@/app/transactions/payable-actions"

const mockT = () => ""
const mockSite = { id: "site" }
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: mockT }) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: mockSite }) }))
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => ({ siteId: "site", capabilities: {}, can: () => true }) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ isReady: true, canAccessNavKey: () => true }) }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header> }))
jest.mock("@/app/transactions/components/CreateExpenseDialog", () => ({ CreateExpenseDialog: () => null }))
jest.mock("@/app/transactions/actions", () => ({ getExpenseById: jest.fn() }))
jest.mock("@/app/transactions/payable-actions", () => ({ settleExpensePayable: jest.fn() }))
jest.mock("@/app/accounting/chart", () => ({ getActiveExpenseAccounts: async () => [] }))
jest.mock("@/app/accounting/ensure", () => ({}))

const expense = { id: "expense", site_id: "site", category: "Office", currency: "USD", amount: 125, type: "fixed",
  date: "2026-07-01", created_at: "2026-07-01", payable: { amount: 125, amount_due: 25, currency: "USD", due_date: null, vendor: { name: "Office Supply" } } }

async function openDetail() {
  const params = Promise.resolve({ id: "expense" })
  await act(async () => { render(<ExpenseDetailPage params={params} />) })
}
beforeAll(() => { Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true }) })
beforeEach(() => { jest.clearAllMocks() })

it("reloads the authoritative balance after a full settlement and never offers edit or delete", async () => {
  jest.mocked(getExpenseById).mockResolvedValueOnce({ expense, error: null }).mockResolvedValueOnce({
    expense: { ...expense, payable: { ...expense.payable, amount_due: 0 } }, error: null,
  })
  jest.mocked(settleExpensePayable).mockResolvedValue({ error: null })
  await openDetail()
  expect(screen.queryByRole("group", { name: "Expense editing" })).not.toBeInTheDocument()
  expect(screen.queryByRole("group", { name: "Expense deletion" })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Record payment" }))
  expect(await screen.findByText("Payable expense · Paid")).toBeInTheDocument()
  expect(getExpenseById).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument()
})

it("leaves the normal expense workflow intact", async () => {
  jest.mocked(getExpenseById).mockResolvedValueOnce({ expense: { ...expense, payable: null }, error: null })
  await openDetail()
  expect(screen.getByRole("group", { name: "Expense editing" })).toBeInTheDocument()
  expect(screen.getByRole("group", { name: "Expense deletion" })).toBeInTheDocument()
  expect(screen.queryByRole("region", { name: "Expense payable" })).not.toBeInTheDocument()
})