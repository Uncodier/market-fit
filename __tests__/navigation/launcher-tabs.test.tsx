import { fireEvent, render, screen, within } from "@testing-library/react"
import { useSearchParams } from "next/navigation"
import NavigationPage from "@/app/navigation/page"
import { localeMessages } from "@/app/context/locale-catalog"
import { navigateOrAssign } from "@/lib/navigation/stale-router"

let mockAllowed: Set<string> | undefined
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => localeMessages.es[key] ?? key }),
}))
jest.mock("@/app/components/navigation/use-sidebar-nav-keys", () => ({ useSidebarNavKeys: () => new Set(["catalog"]) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: (key: string) => !mockAllowed || mockAllowed.has(key) }),
}))
jest.mock("@/lib/navigation/stale-router", () => ({ navigateOrAssign: jest.fn() }))

beforeEach(() => {
  mockAllowed = undefined
  jest.clearAllMocks()
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams("artifact=true") as ReturnType<typeof useSearchParams>)
})

function selectTab(name: string) {
  const tab = screen.getByRole("tab", { name })
  fireEvent.mouseDown(tab, { button: 0 })
  expect(tab).toHaveAttribute("aria-selected", "true")
  return within(screen.getByRole("tabpanel", { name }))
}

test.each([false, true])("switches grouping without navigating and opens a repeated app from either goal (overlay=%s)", isOverlay => {
  const onClose = jest.fn()
  render(<NavigationPage isOverlay={isOverlay} onClose={isOverlay ? onClose : undefined} />)
  const header = within(screen.getByRole("banner"))
  const logo = header.getByRole("img", { name: "Makinari" })
  expect(logo.closest("picture")?.previousElementSibling).toBe(header.getByRole("button", { name: localeMessages.es["common.back"] || "Back" }))
  expect(logo).toHaveAttribute("src", "/images/combination_mark.png")
  const selector = header.getByRole("tablist", { name: "Agrupar apps" })
  expect(selector).toHaveClass("justify-self-end", "row-start-1")
  expect(header.getByRole("textbox")).toBeVisible()
  expect(within(selector).getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Por rol", "Por stack", "Por objetivo", "A–Z"])
  expect(screen.getByRole("tab", { name: "Por rol" })).toHaveAttribute("aria-selected", "true")

  const stack = selectTab("Por stack")
  expect(stack.getByRole("region", { name: "Marketing inbound" })).toBeVisible()
  expect(stack.getByRole("region", { name: "Automatización" })).toBeVisible()

  const goal = selectTab("Por objetivo")
  expect(goal.getByRole("region", { name: "Gestionar reservas" })).toBeVisible()
  expect(goal.queryByRole("region", { name: "Marketing inbound" })).not.toBeInTheDocument()
  expect(navigateOrAssign).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()

  const copies = ["Vender en línea", "Vender en sucursal"].map(name =>
    within(goal.getByRole("region", { name })).getByRole("button", { name: /catálogo/i }),
  )
  expect(within(copies[0]).getByRole("img").getAttribute("src")).toBe(within(copies[1]).getByRole("img").getAttribute("src"))
  expect(document.querySelectorAll("#tour-app-catalog")).toHaveLength(1)
  for (const tile of copies) {
    fireEvent.click(tile)
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), "/catalog?artifact=true")
  }
  expect(onClose).toHaveBeenCalledTimes(isOverlay ? 2 : 0)
})

test("keeps the app search when switching views, and omits restricted apps and empty groups", () => {
  mockAllowed = new Set(["catalog"])
  render(<NavigationPage />)
  const search = screen.getByRole("textbox")
  fireEvent.change(search, { target: { value: "catálogo" } })
  for (const tab of ["Por objetivo", "Por stack", "Por rol", "A–Z"]) {
    const panel = selectTab(tab)
    const tiles = panel.getAllByRole("button")
    expect(tiles.length).toBeGreaterThan(0)
    expect(tiles.every(tile => /catálogo/i.test(tile.textContent ?? ""))).toBe(true)
    expect(search).toHaveValue("catálogo")
    expect(panel.queryByRole("region", { name: "Automatizar tareas recurrentes" })).not.toBeInTheDocument()
  }
  fireEvent.change(search, { target: { value: "no-such-app" } })
  expect(screen.getByRole("status")).toHaveTextContent("No se encontraron apps")
  fireEvent.change(search, { target: { value: "" } })
  const goal = selectTab("Por objetivo")
  expect(goal.queryByRole("region", { name: "Automatizar tareas recurrentes" })).not.toBeInTheDocument()
  expect(within(goal.getByRole("region", { name: "Vender en sucursal" })).getAllByRole("button")).toHaveLength(1)
  expect(goal.getByRole("button", { name: /perfil/i })).toBeVisible()
})

test("finds HR by abbreviation and distinguishes commercial and employment contracts", () => {
  mockAllowed = new Set(["humanResources", "salesContracts", "contractTemplates", "contracts"])
  render(<NavigationPage />)
  const search = screen.getByRole("textbox")
  for (const [tab, query] of [["Por rol", "HR"], ["Por stack", "RR. HH."], ["Por objetivo", "RRHH"], ["A–Z", "HR"]]) {
    fireEvent.change(search, { target: { value: query } })
    const panel = selectTab(tab)
    fireEvent.click(panel.getByRole("button", { name: /Recursos humanos/ }))
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), "/settings?artifact=true&tab=hr&settingsNav=hidden")
  }
  fireEvent.change(search, { target: { value: "contratos" } })
  const panel = within(screen.getByRole("tabpanel", { name: "A–Z" }))
  expect(panel.getAllByRole("button")).toHaveLength(3)
  for (const [label, path] of [["Contratos comerciales", "/contracts"], ["Plantillas de contratos", "/contracts/templates"], ["Contratos", "/hr/contracts"]]) {
    fireEvent.click(panel.getByText(label))
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), `${path}?artifact=true`)
  }
})

test("shows Digital purchases under Buying and opens the existing library route", () => {
  mockAllowed = new Set(["purchasesLibrary"])
  render(<NavigationPage />)

  const buying = within(screen.getByRole("region", { name: "Egresos" }))
  const tile = buying.getByRole("button", { name: /Compras digitales/ })
  expect(within(tile).getByText("Compras digitales")).toBeVisible()
  expect(buying.queryByText("Archivos")).not.toBeInTheDocument()
  expect(within(tile).getByAltText("Compras digitales app icon")).toHaveAttribute(
    "src", "/images/modules/catalog/purchasesLibrary.7569c91ca716.webp",
  )
  fireEvent.click(tile)
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), "/purchases/library?artifact=true")
})

test("finds a stack or goal by its translated name without surfacing restricted apps", () => {
  mockAllowed = new Set(["campaigns", "catalog"])
  render(<NavigationPage />)
  const search = screen.getByRole("textbox")
  for (const [tab, query, heading] of [
    ["Por stack", "inbound", "Marketing inbound"],
    ["Por objetivo", "sucursal", "Vender en sucursal"],
  ]) {
    const panel = selectTab(tab)
    fireEvent.change(search, { target: { value: query } })
    const section = panel.getByRole("region", { name: heading })
    expect(panel.getAllByRole("region")).toHaveLength(1)
    expect(within(section).getAllByRole("button")).toHaveLength(1)
  }
})

test.each([
  ["publicidad", "Planificar y medir campañas de publicidad", "campaigns", "/campaigns"],
  ["automatizar canales", "Automatizar canales de mensajería", "agentsConfiguration", "/agents"],
  ["redes", "Publicar y medir resultados en redes sociales", "content", "/content"],
])("finds an accessible marketing goal by searching for %s", (query, heading, key, href) => {
  mockAllowed = new Set([key])
  render(<NavigationPage />)
  const panel = selectTab("Por objetivo")
  fireEvent.change(screen.getByRole("textbox"), { target: { value: query } })
  fireEvent.click(within(panel.getByRole("region", { name: heading })).getByRole("button"))
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), `${href}?artifact=true`)
})

test("opens the permitted support, collections and withdrawal apps from their respective groups", () => {
  mockAllowed = new Set(["chat", "accountsReceivable", "payments"])
  render(<NavigationPage />)
  const search = screen.getByRole("textbox")
  for (const [tab, query, heading, href] of [
    ["Por stack", "posventa", "Atención al cliente y posventa", "/chat"],
    ["Por objetivo", "cobrar a clientes", "Cobrar a clientes", "/accounts-receivable"],
    ["Por objetivo", "retirar fondos", "Consultar saldo y retirar fondos", "/payments"],
  ]) {
    const panel = selectTab(tab)
    fireEvent.change(search, { target: { value: query } })
    const section = panel.getByRole("region", { name: heading })
    fireEvent.click(within(section).getByRole("button"))
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), `${href}?artifact=true`)
  }
})

test("A–Z lists each permitted app once in translated title order without sections", () => {
  mockAllowed = new Set(["leads", "catalog"])
  render(<NavigationPage />)
  const panel = selectTab("A–Z")
  expect(panel.queryByRole("heading")).not.toBeInTheDocument()
  const tiles = panel.getAllByRole("button")
  expect(tiles.map(tile => tile.textContent)).toEqual(["Catálogo", "Clientes", "Perfil"])
  fireEvent.click(tiles[1])
  expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), "/leads?artifact=true")
})
