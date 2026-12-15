"use server"

import { z } from "zod"
import { requirePurchaseAccess } from "@/app/purchases/purchase-access"
import { mapPurchase } from "@/app/purchases/purchase-mappers"
import type { Purchase } from "@/app/types"
import { consolidatePayables, isPayableBill, type PayableAccount, type PayableExpense, type PayableInvoice, type PayableOrderFilter } from "./summary"

const uuid = z.string().uuid()
const scope = z.enum(["active", "cancelled"])
const invoiceFields = "id, site_id, vendor_company_id, title, amount_due, currency, status, purchase_date, due_date, created_at, updated_at, vendor:companies!vendor_company_id!inner(id, name, email)"
const expenseFields = "id, site_id, description, date, created_at, updated_at, payable_vendor_company_id, payable_due_date, currency, payable_amount_due, vendor:companies!payable_vendor_company_id!inner(id, name, email)"

type Client = Awaited<ReturnType<typeof requirePurchaseAccess>>["supabase"]
type Result<T> = { data: T[]; error?: string }

// Do not stop on a short page: PostgREST may impose a lower cap than the requested range.
async function readPages<T>(key: keyof T, fetchPage: (cursor: string | null) =>
  PromiseLike<{ data: unknown; error: unknown }>): Promise<Result<T>> {
  const rows: T[] = []
  let cursor: string | null = null
  while (true) {
    const { data, error } = await fetchPage(cursor)
    if (error || !Array.isArray(data)) return { data: [], error: "Failed to load accounts payable" }
    if (!data.length) return { data: rows }
    const next = data[data.length - 1][key]
    if (typeof next !== "string" || !next || (cursor && next <= cursor)) {
      return { data: [], error: "Unable to load all open bills. Please retry." }
    }
    rows.push(...data)
    cursor = next
  }
}

function readBills(supabase: Client, siteId: string, orderFilter: PayableOrderFilter, vendorId?: string) {
  return readPages<PayableInvoice>("id", cursor => {
    let query = supabase.from("purchases").select(vendorId
      ? `${invoiceFields}, amount, payments, accounting_state, stock_received` : invoiceFields)
      .eq("site_id", siteId)
      .in("status", orderFilter === "cancelled" ? ["cancelled"] : ["pending", "completed"])
      .gt("amount_due", 0).order("id", { ascending: true }).range(0, 499)
    if (vendorId) query = query.eq("vendor_company_id", vendorId)
    return cursor ? query.gt("id", cursor) : query
  })
}

function readExpenses(supabase: Client, siteId: string) {
  return readPages<PayableExpense>("id", cursor => {
    const query = supabase.from("transactions").select(expenseFields)
      .eq("site_id", siteId).is("sale_order_id", null).not("payable_vendor_company_id", "is", null).gt("payable_amount_due", 0)
      .order("id", { ascending: true }).range(0, 499)
    return cursor ? query.gt("id", cursor) : query
  })
}

export async function getAccountsPayable(siteId: string, orderFilter: PayableOrderFilter = "active"):
  Promise<Result<PayableAccount>> {
  if (!uuid.safeParse(siteId).success || !scope.safeParse(orderFilter).success) {
    return { data: [], error: "Invalid accounts payable request" }
  }
  try {
    const { supabase } = await requirePurchaseAccess(siteId, "select")
    const [bills, expenses] = await Promise.all([
      readBills(supabase, siteId, orderFilter),
      orderFilter === "active" ? readExpenses(supabase, siteId) : { data: [], error: undefined },
    ])
    const error = bills.error || expenses.error
    if (error) return { data: [], error }
    return { data: consolidatePayables(bills.data, siteId, orderFilter, expenses.data) }
  } catch {
    return { data: [], error: "Unable to access accounts payable" }
  }
}

export async function getPayableBills(siteId: string, vendorId: string,
  orderFilter: PayableOrderFilter = "active"): Promise<Result<Purchase>> {
  if (!uuid.safeParse(siteId).success || !uuid.safeParse(vendorId).success || !scope.safeParse(orderFilter).success) {
    return { data: [], error: "Invalid accounts payable request" }
  }
  try {
    const { supabase } = await requirePurchaseAccess(siteId, "select")
    const bills = await readBills(supabase, siteId, orderFilter, vendorId)
    if (bills.error) return { data: [], error: bills.error }
    const data = bills.data.filter(bill => bill.vendor_company_id === vendorId &&
      isPayableBill(bill, siteId, orderFilter)).map(bill => ({
      ...mapPurchase(bill), currency: bill.currency && /^[A-Z]{3}$/.test(bill.currency) ? bill.currency : "Unknown",
    }))
    return { data }
  } catch {
    return { data: [], error: "Unable to access accounts payable" }
  }
}
