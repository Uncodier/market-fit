import type { ReactNode } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import OrderLinesPage from "@/app/order-lines/page"
import { listOrderLines } from "@/app/order-lines/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: "site" } }) }))
jest.mock("@/app/context/PermissionContext", () => ({ usePermissions: () => ({ can: () => true }), useOptionalPermissions: () => null }))
jest.mock("@/app/components/auth/auth-provider", () => ({ useAuthContext: () => ({ user: null }) }))
jest.mock("@/app/order-lines/actions", () => ({ listOrderLines: jest.fn(async () => ({ data: [], count: 0 })) }))
jest.mock("@/app/inventory/actions", () => ({ listLocations: jest.fn(async () => ({ data: [] })) }))
jest.mock("@/app/orders/hooks/useOrdersRealtime", () => ({ useOrdersRealtime: jest.fn() }))
jest.mock("@/app/order-lines/use-order-line-operations", () => ({ useOrderLineOperations: () => ({ assignees: [] }) }))
jest.mock("@/app/components/ui/sticky-header", () => ({ StickyHeader: ({ children }: { children: ReactNode }) => children }))
jest.mock("@/app/components/ui/mobile-filters-drawer", () => ({
  MobileFiltersDrawer: ({ children }: { children: ReactNode }) => children,
  FilterContainer: ({ children }: { children: ReactNode }) => children,
  FilterSection: ({ children }: { children: ReactNode }) => children,
}))

it("renders Spanish tabs and requests the Not Completed filter from the server", async () => {
  render(<SWRConfig value={{ provider: () => new Map() }}>
    <LocalizationProvider preferredLocale="es"><OrderLinesPage /></LocalizationProvider>
  </SWRConfig>)
  expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual([
    "Todas", "No completadas", "Pendientes", "En progreso", "Completadas", "Devueltas", "Canceladas",
  ])
  const tab = screen.getByRole("tab", { name: "No completadas" })
  expect(tab).toHaveAttribute("title", "Líneas pendientes y en progreso")
  fireEvent.mouseDown(tab, { button: 0 })
  await waitFor(() => expect(listOrderLines).toHaveBeenLastCalledWith(expect.objectContaining({
    siteId: "site", status: "not_completed", page: 1,
  })))
  expect(tab).toHaveAttribute("aria-selected", "true")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Café" } })
  expect(screen.getAllByRole("button", { name: "Borrar búsqueda" }).length).toBeGreaterThan(0)
})