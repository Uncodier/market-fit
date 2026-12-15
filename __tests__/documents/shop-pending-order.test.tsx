import React, { act, Suspense } from "react"
import { render, screen } from "@testing-library/react"
import { getDeviceOrderHref } from "@/app/commerce/device-order-href"
import { loadSiteBranding } from "@/app/documents/site-branding"
import { getOrderByPublicToken } from "@/app/orders/send-actions"
import PublicOrderPage from "@/app/so/[token]/page"
import { createServiceClient } from "@/lib/supabase/server"

jest.mock("@/lib/supabase/server", () => ({ createServiceClient: jest.fn() }))
jest.mock("@/app/documents/site-branding", () => ({
  ...jest.requireActual("@/app/documents/site-branding"), loadSiteBranding: jest.fn(),
}))
jest.mock("@/app/documents/document-pdf", () => ({}))
jest.mock("@/app/documents/components/PublicDocumentShopNav", () => ({ PublicDocumentShopNav: () => null }))

const token = "fixture-public-order-token"
const site = { id: "seller", name: "Example Shop", logo_url: null, url: null }
const order = {
  id: "order", order_number: "SO-100", site_id: site.id, status: "pending", site,
  currency: "USD", total: 30, sale_order_items: [{ name: "Test item", quantity: 1, unit_price: 30 }],
}
const sale = { status: "pending", amount_due: 12, payment_method: "card", leads: null }

function orderRead(data: unknown, error: { code: string; message: string } | null = null) {
  const result = { data, error }
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue(result),
  }
  const from = jest.fn().mockReturnValue(query)
  jest.mocked(createServiceClient).mockResolvedValue({ from })
  return { query, from }
}

async function openFromShop() {
  const href = getDeviceOrderHref({ orderId: order.id, publicAccessToken: token, status: "pending" }, "/shop/example")
  const { pathname } = new URL(href, window.location.origin)
  expect(pathname).toBe(`/so/${token}`)
  const params = Promise.resolve({ token: pathname.split("/")[2] })
  await act(async () => { render(<Suspense fallback={null}><PublicOrderPage params={params} /></Suspense>) })
  expect(await screen.findByText("#SO-100")).toBeVisible()
  expect(screen.getByText("Test item")).toBeVisible()
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(loadSiteBranding).mockResolvedValue({ site, locale: "en", location: null })
})

it("opens a pending Shop order with its own sale and offers payment without starting checkout", async () => {
  const { query } = orderRead({ ...order, sales: sale })
  await openFromShop()
  expect(query.eq).toHaveBeenCalledWith("public_access_token", token)
  expect(query.select.mock.calls[0][0]).toContain("sales!sale_orders_sale_id_fkey(")
  expect(screen.getByRole("button", { name: "Pay Now" })).toBeEnabled()
  expect(global.fetch).not.toHaveBeenCalled()
})

it("shows the order without payment or an unscoped sale lookup if the composite join has no match", async () => {
  const { from } = orderRead({ ...order, sale_id: "unmatched-sale", sales: null })
  await openFromShop()
  expect(from.mock.calls).toEqual([["sale_orders"]])
  expect(screen.queryByRole("button", { name: "Pay Now" })).not.toBeInTheDocument()
})

it("keeps a pending fulfillment order viewable without offering to collect a settled balance again", async () => {
  orderRead({ ...order, sales: { ...sale, status: "completed", amount_due: 0 } })
  await openFromShop()
  expect(screen.queryByRole("button", { name: "Pay Now" })).not.toBeInTheDocument()
})

it.each([
  { status: "cancelled" },
  { public_access_token_expires_at: "2000-01-01T00:00:00Z" },
  { public_access_token_revoked_at: "2000-01-01T00:00:00Z" },
])("withholds the document and balance for unavailable orders or links: %j", async details => {
  orderRead({ ...order, sales: sale, ...details })
  expect(await getOrderByPublicToken(token)).toEqual({ error: expect.stringContaining("no longer available") })
  expect(loadSiteBranding).not.toHaveBeenCalled()
})

it("does not expose schema errors to the buyer or mistake a failed read for a missing order", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => {})
  orderRead(null, { code: "PGRST200", message: "Could not find a relationship in the schema cache" })
  try {
    expect(await getOrderByPublicToken(token)).toEqual({ error: "Unable to load this order. Please try again." })
    expect(log).toHaveBeenCalledWith("Public order lookup failed", { code: "PGRST200" })
  } finally {
    log.mockRestore()
  }
  orderRead(null)
  expect(await getOrderByPublicToken(token)).toEqual({ error: "Order not found" })
})
