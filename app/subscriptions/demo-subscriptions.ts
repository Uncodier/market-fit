import { isoDaysAgo, isoDaysFromNow } from "@/lib/demo-data/factories"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import type { Subscription } from "@/app/types"
import type { SubscriptionDetail, SubscriptionInvoice } from "./actions"
import { getSubscriptionCurrency } from "./currency"
import { isOutstandingInvoice, type SubscriptionListItem } from "./invoice-summary"

type DemoRow = { subscription: SubscriptionDetail; invoices: SubscriptionInvoice[] }
type DemoFixtures = {
  subscriptions?: (Omit<Subscription, "next_billing_date"> & { next_billing_date?: string | null })[]
  leads?: (SubscriptionDetail["lead"] & { site_id: string })[]
  catalog_items?: (SubscriptionDetail["catalog_item"] & { site_id: string })[]
}

function makeDemoInvoices(subscription: SubscriptionDetail): SubscriptionInvoice[] {
  const { id, amount, catalog_item } = subscription
  const currency = getSubscriptionCurrency(subscription)
  const paidDate = subscription.start_date
  const invoices: SubscriptionInvoice[] = [{
    id: `${id}-paid`, title: `${catalog_item.name} — first cycle`, invoiceNumber: `${id.toUpperCase()}-01`,
    amount, amountDue: 0, currency, status: "completed", saleDate: paidDate,
    payments: [{ id: `${id}-payment`, amount, date: paidDate, method: "credit_card" }],
  }]
  if (subscription.status === "active") {
    invoices.unshift({
      id: `${id}-open`, title: `${catalog_item.name} — current cycle`, invoiceNumber: `${id.toUpperCase()}-02`,
      amount, amountDue: amount, currency, status: "pending", saleDate: isoDaysAgo(10).slice(0, 10),
      dueDate: isoDaysFromNow(5).slice(0, 10), payments: [],
    })
  }
  return invoices
}

/** Presentation-only invoice history; never added to sales, accounting, or payments. */
async function loadDemoSubscriptions(siteId: string): Promise<DemoRow[]> {
  if (!isKnownDemoSite(siteId)) return []
  const { getDemoData } = await import("@/lib/demo-data")
  const data: DemoFixtures | null = await getDemoData(siteId)
  return (data?.subscriptions ?? []).flatMap((row) => {
    if (row.site_id !== siteId) return []
    const lead = data?.leads?.find((lead) => lead.id === row.lead_id && lead.site_id === siteId)
    const item = data?.catalog_items?.find((item) => item.id === row.catalog_item_id && item.site_id === siteId)
    if (!lead || !item) return []
    const subscription: SubscriptionDetail = {
      ...row,
      lead: { id: lead.id, name: lead.name, email: lead.email ?? null, phone: lead.phone ?? null, status: lead.status ?? null },
      catalog_item: { id: item.id, name: item.name, description: item.description ?? null, kind: item.kind ?? null, currency: item.currency },
      next_billing_date: row.next_billing_date ?? undefined,
    }
    return [{ subscription, invoices: makeDemoInvoices(subscription) }]
  })
}

export async function listDemoSubscriptions(siteId: string): Promise<{ data: SubscriptionListItem[] }> {
  const rows = await loadDemoSubscriptions(siteId)
  return { data: rows.map(({ subscription, invoices }) => ({
    ...subscription,
    lead: { name: subscription.lead.name, email: subscription.lead.email ?? undefined },
    catalog_item: { id: subscription.catalog_item.id, name: subscription.catalog_item.name },
    currency: getSubscriptionCurrency(subscription),
    pendingInvoices: invoices.filter(isOutstandingInvoice).map(({ id, title, invoiceNumber, amountDue, currency }) => (
      { id, title, invoiceNumber, amountDue, currency }
    )),
  })) }
}

export async function getDemoSubscriptionDetail(siteId: string, id: string) {
  return (await loadDemoSubscriptions(siteId)).find((row) => row.subscription.id === id)
}