import React from "react"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import SubscriptionsPage from "@/app/subscriptions/page"
import SubscriptionDetailPage from "@/app/subscriptions/[id]/page"
import { getSubscriptionDetail, getSubscriptions } from "@/app/subscriptions/actions"
import { getDemoSubscriptionDetail, listDemoSubscriptions } from "@/app/subscriptions/demo-subscriptions"
import { availableDemos } from "@/lib/demo-data/registry"

const liveSiteId = "11111111-1111-4111-8111-111111111111"
const ecomSiteId = "demo-ecom-es-456"
let mockSiteId = liveSiteId
const mockTranslate = (key: string) => key
const mockPush = jest.fn()

jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: mockPush }) }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: mockSiteId } }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: mockTranslate, locale: "en" }) }))
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: () => null }))
jest.mock("@/app/hooks/use-mobile-view", () => ({ useIsMobile: () => false }))
jest.mock("@/app/components/navigation/topbar-primary-actions", () => ({ TopBarListState: () => null }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
jest.mock("@/app/subscriptions/actions", () => ({ getSubscriptions: jest.fn(), getSubscriptionDetail: jest.fn() }))
jest.mock("@/app/subscriptions/delete-subscription", () => ({ deleteSubscription: jest.fn() }))
jest.mock("@/app/subscriptions/register-payment", () => ({ registerSubscriptionPayment: jest.fn() }))
jest.mock("@/app/subscriptions/generate-period-invoice", () => ({ generatePeriodInvoice: jest.fn() }))
jest.mock("@/app/subscriptions/update-details", () => ({}))
jest.mock("@/app/subscriptions/components/CreateSubscriptionDialog", () => ({
  CreateSubscriptionDialog: ({ open }: { open: boolean }) => open ? <div role="dialog" /> : null,
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockSiteId = liveSiteId
  jest.mocked(getSubscriptions).mockResolvedValue({ data: [] })
})

afterEach(() => { document.cookie = "market_fit_demo_site_id=; Max-Age=0; path=/" })

it.each(availableDemos)("loads linked subscription examples in $name", async ({ id }) => {
  const { data } = await listDemoSubscriptions(id)
  expect(data.length).toBeGreaterThan(1)
  expect(data.every((row) => row.site_id === id && row.lead?.name && row.catalog_item?.name)).toBe(true)
  const active = data.find((row) => row.status === "active")!
  const detail = await getDemoSubscriptionDetail(id, active.id)
  expect(detail?.subscription.id).toBe(active.id)
  expect(detail?.invoices).toEqual(expect.arrayContaining([
    expect.objectContaining({ status: "completed", amountDue: 0, payments: [expect.objectContaining({ amount: active.amount })] }),
    expect.objectContaining({ status: "pending", amountDue: active.amount }),
  ]))
  expect(active.pendingInvoices).toEqual([expect.objectContaining({ amountDue: active.amount })])
})

it("does not resolve fixtures in a real, unknown, or different demo workspace", async () => {
  await expect(listDemoSubscriptions(liveSiteId)).resolves.toEqual({ data: [] })
  await expect(listDemoSubscriptions("demo-unknown")).resolves.toEqual({ data: [] })
  await expect(getDemoSubscriptionDetail("demo-habituall", "sub-ecom-1")).resolves.toBeUndefined()
})

it("uses read-only demo rows even if the selected site has not caught up", async () => {
  document.cookie = `market_fit_demo_site_id=${ecomSiteId}; path=/`
  render(<SWRConfig value={{ provider: () => new Map() }}><SubscriptionsPage /></SWRConfig>)
  const rows = await screen.findAllByText("Style Club membership")
  expect(rows).toHaveLength(4)
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  const row = rows[0].closest("tr")!
  expect(within(row).queryByRole("button")).not.toBeInTheDocument()
  fireEvent.click(row)
  expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/subscriptions\/sub-ecom-/))
  act(() => { window.dispatchEvent(new Event("subscriptions:create")) })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(getSubscriptions).not.toHaveBeenCalled()
})

it("loads demo detail and its billing history without enabling live invoice actions", async () => {
  mockSiteId = ecomSiteId
  await act(async () => {
    render(<SubscriptionDetailPage params={Promise.resolve({ id: "sub-ecom-1" })} />)
  })
  expect(await screen.findByRole("heading", { name: "Style Club membership" })).toBeInTheDocument()
  expect(screen.getByText("Style Club membership — current cycle")).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: "New invoice" })).not.toBeInTheDocument()
  expect(getSubscriptionDetail).not.toHaveBeenCalled()
})

it("still loads the authorized list for a real workspace", async () => {
  render(<SWRConfig value={{ provider: () => new Map() }}><SubscriptionsPage /></SWRConfig>)
  expect(await screen.findByText("subscriptions.empty.title")).toBeInTheDocument()
  expect(getSubscriptions).toHaveBeenCalledWith(liveSiteId)
})