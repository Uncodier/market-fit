import "@testing-library/jest-dom"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import { settleExpensePayable } from "@/app/transactions/payable-actions"
import { ExpenseSettlement } from "@/app/transactions/components/ExpenseSettlement"
import { randomUUID } from "node:crypto"

jest.mock("sonner", () => ({ toast: { success: jest.fn(), warning: jest.fn() } }))
jest.mock("@/app/transactions/payable-actions", () => ({ settleExpensePayable: jest.fn() }))
let mockUpdate = true
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => ({ siteId: "site", capabilities: {}, can: (cmd: string) => cmd === "update" && mockUpdate }) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useOptionalScreenAccess: () => ({ isReady: true, canAccessNavKey: () => true }) }))

function setup(due = 50) {
  const onRecorded = jest.fn()
  render(<ExpenseSettlement siteId="site" transactionId="expense" payable={{
    amount: 100, amount_due: due, due_date: "2027-10-15", currency: "EUR", vendor: { name: "Office Supply" },
  }} onRecorded={onRecorded} />)
  return onRecorded
}
beforeAll(() => { Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true }) })
beforeEach(() => { jest.clearAllMocks(); mockUpdate = true })

it("shows creditor, due date and the remaining balance in the expense currency", () => {
  setup()
  for (const label of ["Office Supply", "Oct 15, 2027", "€100.00", "€50.00"]) expect(screen.getByText(label)).toBeInTheDocument()
  expect(screen.getByLabelText("Payment amount (EUR)")).toHaveValue(50)
})

it.each(["0", "-1", "0.001", "50.01"])("rejects invalid amount %s", value => {
  setup(); const input = screen.getByRole("spinbutton")
  fireEvent.change(input, { target: { value } }); fireEvent.submit(input.closest("form")!)
  expect(screen.getByRole("alert")).toHaveTextContent("remaining balance"); expect(settleExpensePayable).not.toHaveBeenCalled()
})

it.each([["15.75", undefined], ["50", "Payment recorded; journal synchronization is pending review."]] as const)("records %s once with a stable request ID on retry", async (value, warning) => {
  jest.mocked(settleExpensePayable).mockResolvedValueOnce({ error: "Payment unavailable" }).mockResolvedValueOnce({ error: null, warning })
  const refresh = jest.fn(); window.addEventListener("expense:payables-changed", refresh)
  try {
    const onRecorded = setup(); const button = screen.getByRole("button", { name: "Record payment" })
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value } }); fireEvent.click(button)
    expect(await screen.findByRole("alert")).toHaveTextContent("Payment unavailable")
    expect(refresh).not.toHaveBeenCalled(); expect(onRecorded).not.toHaveBeenCalled()
    fireEvent.click(button); fireEvent.click(button)
    await waitFor(() => expect(onRecorded).toHaveBeenCalledTimes(1))
    expect(settleExpensePayable).toHaveBeenCalledTimes(2)
    const [first, second] = jest.mocked(settleExpensePayable).mock.calls
    expect(first[0]).toEqual({ siteId: "site", transactionId: "expense", requestId: expect.any(String), amount: Number(value) }); expect(second).toEqual(first)
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ detail: { siteId: "site" } }))
    if (warning) expect(toast.warning).toHaveBeenCalledWith(warning)
    else expect(toast.success).toHaveBeenCalledWith("Payment recorded.")
    expect(button).toBeDisabled()
  } finally { window.removeEventListener("expense:payables-changed", refresh) }
})

it.each([[0, true], [50, false]] as const)("has no payment form for balance %s and permission %s", (balance, permission) => {
  mockUpdate = permission; setup(balance)
  expect(screen.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument()
})