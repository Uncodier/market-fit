import { fireEvent, render, screen } from "@testing-library/react"
import { CatalogEmpty } from "@/app/catalog/components/CatalogEmpty"
import { ModifierGroupsTable } from "@/app/catalog/components/ModifierGroupsTable"
import { PriceListsTable } from "@/app/price-lists/components/PriceListsTable"
import { PromotionsTable } from "@/app/promotions/components/PromotionsTable"

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ locale: "en", t: () => "" }),
}))

const paging = { page: 1, pageSize: 50, totalCount: 0, onPageChange: jest.fn(), onOpen: jest.fn() }

it.each([
  [<CatalogEmpty state="active" />, "No items found", /before offering them in your sales channels/],
  [<ModifierGroupsTable groups={[]} hasSearch={false} onOpen={jest.fn()} />, "No modifier groups", /catalog products as options/],
  [<PriceListsTable {...paging} lists={[]} onEdit={jest.fn()} />, "No price lists", /assign it to a customer/],
  [<PromotionsTable {...paging} promotions={[]} hasFilters={false} />, "No promotions found", /A campaign is required/],
] as const)("explains a base empty collection without an inline create action (%#)", (component, title, prerequisite) => {
  render(component)
  expect(screen.getByRole("heading", { name: title }).closest('[data-empty-card="fancy"]')).toBeInTheDocument()
  expect(screen.getByText(prerequisite)).toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(screen.queryByRole("link")).not.toBeInTheDocument()
})

it.each([
  [<CatalogEmpty state="archived" />, "No archived items"],
  [<CatalogEmpty state="filtered" />, "No matching catalog items"],
  [<ModifierGroupsTable groups={[]} hasSearch onOpen={jest.fn()} />, "No matching modifier groups"],
  [<PromotionsTable {...paging} promotions={[]} hasFilters />, "No matching promotions"],
] as const)("does not present filtered results as the base empty collection (%#)", (component, title) => {
  render(component)
  expect(screen.getByRole("heading", { name: title })).toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})

it("keeps price list pagination reachable from a page with no matching prices", () => {
  const onPageChange = jest.fn()
  render(<PriceListsTable {...paging} totalCount={52} lists={[]} onEdit={jest.fn()} onPageChange={onPageChange} />)

  expect(screen.getByRole("heading", { name: "No matching price lists on this page" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: /create list/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "2" }))
  expect(onPageChange).toHaveBeenCalledWith(2)
})