/** @jest-environment node */
import { getAccountsPayable, getPayableBills } from "@/app/accounts-payable/actions"
import { requirePurchaseAccess } from "@/app/purchases/purchase-access"

jest.mock("@/app/purchases/purchase-access", () => ({ requirePurchaseAccess: jest.fn() }))
const siteId = "11111111-1111-4111-8111-111111111111"
const vendorId = "22222222-2222-4222-8222-222222222222"
const invoice = (id: string) => ({ id, site_id: siteId, vendor_company_id: vendorId,
  amount_due: "12.50", amount: 25, payments: [], currency: "USD", status: "completed", title: "Stock",
  due_date: "2026-10-10", purchase_date: "2026-10-01", created_at: "2026-10-01T00:00:00Z", updated_at: null,
  vendor: { id: vendorId, name: "Supplier", email: null } })
const expense = (id: string) => ({ id, site_id: siteId, payable_vendor_company_id: vendorId,
  payable_amount_due: "40", payable_due_date: null, description: "Repair", currency: "USD",
  date: "2026-09-01", created_at: "2026-09-01T00:00:00Z", updated_at: null, vendor: invoice(id).vendor })
type Page = { data?: unknown[]; error?: { message: string } }
function mockQuery(next: () => Page | undefined) {
  const methods = Object.fromEntries(["select", "eq", "is", "not", "in", "gt", "order", "range"].map(name => [name, jest.fn().mockReturnThis()]))
  return Object.assign(methods, { then: (resolve: (page: Page | undefined) => unknown) => Promise.resolve(next()).then(resolve) })
}

describe("accounts payable server boundary", () => {
  const from = jest.fn()
  let query: ReturnType<typeof mockQuery>
  let expenseQuery: ReturnType<typeof mockQuery>
  let responses: Page[], expenseResponses: Page[]
  beforeEach(() => {
    jest.clearAllMocks()
    responses = [{ data: [invoice("a")] }, { data: [invoice("b")] }, { data: [] }]
    expenseResponses = [{ data: [] }]
    query = mockQuery(() => responses.shift())
    expenseQuery = mockQuery(() => expenseResponses.shift())
    from.mockImplementation(table => table === "purchases" ? query : table === "transactions" ? expenseQuery : undefined)
    jest.mocked(requirePurchaseAccess).mockResolvedValue({ supabase: { from } } as never)
  })

  it("validates site, vendor and scope before authorization", async () => {
    expect(await getAccountsPayable("invalid")).toHaveProperty("error", "Invalid accounts payable request")
    expect(await getAccountsPayable(siteId, "all" as never)).toHaveProperty("error")
    expect(await getPayableBills(siteId, "invalid")).toHaveProperty("error")
    expect(await getPayableBills(siteId, vendorId, "all" as never)).toHaveProperty("error")
    expect(requirePurchaseAccess).not.toHaveBeenCalled()
  })

  it.each(["Not authenticated", "Not authorized", "Foreign site"])("denies %s before reading", async message => {
    jest.mocked(requirePurchaseAccess).mockRejectedValue(new Error(message))
    expect(await getAccountsPayable(siteId)).toEqual({ data: [], error: "Unable to access accounts payable" })
    expect(await getPayableBills(siteId, vendorId)).toEqual({ data: [], error: "Unable to access accounts payable" })
    expect(from).not.toHaveBeenCalled()
  })

  it("reads every authorized purchase page without pretending global companies have site_id", async () => {
    expect((await getAccountsPayable(siteId)).data[0]).toMatchObject({ invoiceCount: 2, balances: [{ currency: "USD", amount: 25 }] })
    expect(requirePurchaseAccess).toHaveBeenCalledWith(siteId, "select")
    expect(from).toHaveBeenCalledWith("purchases")
    expect(query.eq).toHaveBeenCalledWith("site_id", siteId)
    expect(query.eq).not.toHaveBeenCalledWith("vendor.site_id", siteId)
    expect(query.in).toHaveBeenCalledWith("status", ["pending", "completed"])
    expect(query.gt).toHaveBeenCalledWith("amount_due", 0)
    expect(query.gt).toHaveBeenCalledWith("id", "b")
    expect(query.range).toHaveBeenCalledWith(0, 499)
    expect(query.select.mock.calls[0][0]).not.toContain("*")
    expect(from.mock.calls.filter(([table]) => table === "purchases")).toHaveLength(3)
  })

  it("reads only opted-in outstanding expenses, paging independently under the same site", async () => {
    expenseResponses = [{ data: [expense("a")] }, { data: [expense("c")] }, { data: [] }]
    const result = await getAccountsPayable(siteId)
    expect(result.data[0]).toMatchObject({ invoiceCount: 4, balances: [{ currency: "USD", amount: 105 }] })
    expect(result.data[0].bills).toHaveLength(2)
    expect(expenseQuery.eq).toHaveBeenCalledWith("site_id", siteId)
    expect(expenseQuery.is).toHaveBeenCalledWith("sale_order_id", null)
    expect(expenseQuery.not).toHaveBeenCalledWith("payable_vendor_company_id", "is", null)
    expect(expenseQuery.gt).toHaveBeenCalledWith("payable_amount_due", 0)
    expect(expenseQuery.gt).toHaveBeenCalledWith("id", "c")
    expect(expenseQuery.order).toHaveBeenCalledWith("id", { ascending: true })
    expect(expenseQuery.select.mock.calls[0][0]).toContain("companies!payable_vendor_company_id!inner")
    expect(expenseQuery.select.mock.calls[0][0]).not.toMatch(/\*|accounting_state/)
    expect(from.mock.calls.map(([table]) => table)).not.toEqual(expect.arrayContaining(["payroll"]))
  })

  it("does not report bill-only totals on an expense read failure", async () => {
    expenseResponses = [{ data: [expense("a")] }, { error: { message: "private expense error" } }]
    expect(await getAccountsPayable(siteId)).toEqual({ data: [], error: "Failed to load accounts payable" })
  })

  it("requests only cancelled purchases for the cancelled tab", async () => {
    responses = [{ data: [{ ...invoice("a"), status: "cancelled" }] }, { data: [] }]
    expect((await getAccountsPayable(siteId, "cancelled")).data[0].invoiceCount).toBe(1)
    expect(query.in).toHaveBeenCalledWith("status", ["cancelled"])
    expect(from).not.toHaveBeenCalledWith("transactions")
  })

  it("scopes payment selection to the supplier and returns mapped bills", async () => {
    const result = await getPayableBills(siteId, vendorId)
    expect(from).not.toHaveBeenCalledWith("transactions")
    expect(query.eq).toHaveBeenCalledWith("vendor_company_id", vendorId)
    expect(result.data).toHaveLength(2)
    expect(result.data[0]).toMatchObject({ id: "a", siteId, vendorCompanyId: vendorId, amountDue: 12.5, currency: "USD" })
    expect(query.select.mock.calls[0][0]).not.toContain("*")
  })

  it("rejects foreign-site and mismatched-vendor rows defensively", async () => {
    responses = [{ data: [{ ...invoice("a"), site_id: "foreign" }, { ...invoice("b"), vendor_company_id: "other" }] }, { data: [] }]
    expect((await getPayableBills(siteId, vendorId)).data).toEqual([])
  })

  it.each(["summary", "bills"])("never returns partial %s results or private provider errors", async target => {
    responses = [{ data: [invoice("a")] }, { error: { message: "private database details" } }]
    const result = target === "summary" ? await getAccountsPayable(siteId) : await getPayableBills(siteId, vendorId)
    expect(result).toEqual({ data: [], error: "Failed to load accounts payable" })
  })

  it.each(["summary", "bills"])("fails safely on a nonadvancing %s cursor", async target => {
    responses = [{ data: [invoice("a")] }, { data: [invoice("a")] }]
    const result = target === "summary" ? await getAccountsPayable(siteId) : await getPayableBills(siteId, vendorId)
    expect(result).toEqual({ data: [], error: "Unable to load all open bills. Please retry." })
  })
})