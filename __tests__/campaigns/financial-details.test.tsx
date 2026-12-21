import "@testing-library/jest-dom"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { FinancialDetails } from "@/app/components/campaign-detail/financial-details"
import type { Campaign } from "@/app/types"

const mockExpenses = jest.fn()
const mockSales = jest.fn()
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/campaigns/actions/transactions/read", () => ({ getCampaignTransactions: () => mockExpenses() }))
jest.mock("@/app/campaigns/actions/sales", () => ({ getCampaignSales: () => mockSales() }))
jest.mock("@/app/transactions/actions", () => ({ deleteExpense: jest.fn() }))
jest.mock("@/app/transactions/components/CreateExpenseDialog", () => ({ CreateExpenseDialog: () => null }))
jest.mock("@/app/components/campaign-detail/campaign-costs-table", () => ({ CampaignCostsTable: () => null }))
jest.mock("@/app/components/campaign-detail/campaign-sales", () => ({
  CampaignSales: ({ onChange }: { onChange: () => void }) => <button onClick={onChange}>Save sale</button>,
}))

function mount() {
  const campaign = { id: "a", siteId: "site", budget: { allocated: 120, remaining: 380, currency: "USD" },
    revenue: { actual: 0, projected: 1800, estimated: 800, currency: "USD" } } as Campaign
  render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    <FinancialDetails campaign={campaign} />
  </SWRConfig>)
}

it("refreshes the summary after a sale without using forecasts as income", async () => {
  mockExpenses.mockResolvedValue({ data: [{ type: "fixed", amount: 50 }] })
  mockSales.mockResolvedValueOnce({ data: [] }).mockResolvedValue({ data: [{ amount: 100, status: "completed" }] })
  mount()
  expect(await screen.findByText("-100%")).toBeVisible()
  expect(screen.getByText("$70.00")).toBeVisible()
  fireEvent.click(screen.getByText("Save sale"))
  await waitFor(() => expect(screen.getByText("100%")).toBeVisible())
})

it("offers retry instead of treating a failed expense read as zero", async () => {
  mockExpenses.mockResolvedValueOnce({ data: null, error: "offline" }).mockResolvedValue({ data: [] })
  mockSales.mockResolvedValue({ data: [] })
  mount()
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load")
  expect(screen.queryByText("$0.00")).not.toBeInTheDocument()
  fireEvent.click(screen.getByText("Retry"))
  expect(await screen.findByText("—")).toBeVisible()
  expect(screen.getAllByText("$120.00")).toHaveLength(2)
})
