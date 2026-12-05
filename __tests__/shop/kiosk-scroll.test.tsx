import { act, render, screen, waitFor } from "@testing-library/react"
import { useRouter } from "next/navigation"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { SelfServiceShopClient } from "@/app/shop/[siteSlug]/self-service/SelfServiceShopClient"
import { SelfServiceProvider } from "@/app/shop/[siteSlug]/self-service/SelfServiceProvider"
import { getShopCatalog } from "@/app/shop/[siteSlug]/actions"
import type { ShopSelfServiceContext } from "@/app/shop/[siteSlug]/shop-route-context"
import type { CatalogItem } from "@/app/types"
import { shopItem } from "./catalog-fixture"

jest.mock("@/app/shop/[siteSlug]/actions", () => ({ getShopCatalog: jest.fn() }))
jest.mock("@/app/components/commerce/PromoListingCard", () => ({ PromoListingCard: () => null }))
jest.mock("@/app/shop/[siteSlug]/ShopSiteFooter", () => ({ ShopSiteFooter: () => null, ShopMobileCartCta: () => null }))
jest.mock("@/app/shop/[siteSlug]/self-service/SelfServiceCart", () => ({ SelfServiceCart: () => null }))
jest.mock("@/app/shop/[siteSlug]/self-service/SelfServiceHeader", () => ({ SelfServiceHeader: () => null }))
jest.mock("@/app/shop/[siteSlug]/self-service/SelfServiceHero", () => ({ SelfServiceHero: () => null }))
const mockCard = jest.fn(({ item }: { item: CatalogItem }) => <article>{item.id}</article>)
jest.mock("@/app/components/commerce/CatalogListingCard", () => ({ CatalogListingCard: (props: { item: CatalogItem }) => mockCard(props) }))

it("prioritizes visible products, streams pages, and never reserves rows for another branch", async () => {
  const observers: { callback: IntersectionObserverCallback; targets: Element[]; margin?: string }[] = []
  const original = Object.getOwnPropertyDescriptor(window, "IntersectionObserver")
  const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo")
  Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: class {
    targets: Element[] = []
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      observers.push({ callback, targets: this.targets, margin: options?.rootMargin })
    }
    observe = (target: Element) => this.targets.push(target)
    disconnect = () => {}
  } })
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: jest.fn() })
  const router = useRouter()
  jest.mocked(useRouter).mockReturnValue(router)
  try {
    const coffee = shopItem("coffee", "Coffee")
    const extra = shopItem("espresso", "Coffee")
    const tea = shopItem("tea", "Tea")
    const hidden = { ...shopItem("remote", "Other branch"), metadata: { pickup_location_ids: ["remote-branch"] } }
    const response = (data: CatalogItem[], count: number) => ({ data, count, totalPages: 1, page: 1, pageSize: 100, offset: 0 })
    let finishFirst!: (page: ReturnType<typeof response>) => void
    let finishLast!: (page: ReturnType<typeof response>) => void
    jest.mocked(getShopCatalog).mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve }))
      .mockImplementationOnce(() => new Promise(resolve => { finishLast = resolve }))
      .mockResolvedValueOnce(response([hidden], 1))
    const context = { site: { id: "site", name: "Shop", settings: {} }, location: { id: "local", name: "Local" }, fulfillmentOptions: ["pickup"] } as ShopSelfServiceContext
    const { container } = render(<LocalizationProvider preferredLocale="en"><SelfServiceProvider context={context}>
      <SelfServiceShopClient initialCatalog={[coffee, tea]} initialCount={15} initialCategoryOffsets={[
        { name: "Other branch", offset: 0, count: 10 }, { name: "Coffee", offset: 1, count: 3 }, { name: "Tea", offset: 2, count: 2 },
      ]} promos={[]} promoBadgesByItemId={{}} />
    </SelfServiceProvider></LocalizationProvider>)
    const observer = () => observers.filter(o => o.margin === "1200px 0px" && o.targets.length).at(-1)
    await waitFor(() => expect(observer()?.targets).toHaveLength(3))
    const [coffeeSection, teaSection, tail] = observer()!.targets
    const emit = (entries: [Element, number][]) => observer()!.callback(entries.map(([target, top]) => ({
      target, isIntersecting: true, boundingClientRect: { top, bottom: top + 80 },
    } as IntersectionObserverEntry)), {} as IntersectionObserver)
    const assertNoGhostRows = () => {
      expect(screen.queryByText("Other branch")).toBeNull()
      expect(container.querySelector("[data-shop-pending-space]")).toBeNull()
    }
    assertNoGhostRows()
    const card = screen.getByText("coffee")
    mockCard.mockClear()
    act(() => emit([[tail, 1400], [teaSection, -400], [coffeeSection, 180]]))
    expect(getShopCatalog).toHaveBeenCalledTimes(1)
    expect(getShopCatalog).toHaveBeenCalledWith("site", expect.objectContaining({ category: "Coffee", selfServiceLocationId: "local" }))
    expect(mockCard).not.toHaveBeenCalled()
    await act(async () => finishFirst(response([coffee, extra], 3)))
    expect(screen.getByText("espresso")).toBeInTheDocument()
    await act(async () => finishLast(response([shopItem("latte", "Coffee")], 3)))
    await act(async () => emit([[tail, 200]]))
    expect(getShopCatalog).toHaveBeenLastCalledWith("site", expect.objectContaining({ category: "Other branch" }))
    assertNoGhostRows()
    expect(screen.getByText("coffee")).toBe(card)
  } finally {
    if (original) Object.defineProperty(window, "IntersectionObserver", original)
    else Reflect.deleteProperty(window, "IntersectionObserver")
    if (scroll) Object.defineProperty(HTMLElement.prototype, "scrollTo", scroll)
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo")
  }
})