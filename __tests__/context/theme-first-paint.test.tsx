import { act, StrictMode } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server.node"
import { ThemeProvider, useTheme } from "@/app/context/ThemeContext"
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/presentation/theme-bootstrap"

function Controls() {
  const { theme, isDarkMode, toggleTheme, setTheme } = useTheme()
  return <>
    <output>{theme}:{isDarkMode ? "dark" : "light"}</output>
    <button onClick={toggleTheme}>Toggle</button>
    <button onClick={() => setTheme("system")}>Use system</button>
  </>
}

function mockSystem(dark: boolean) {
  const query = Object.assign(new EventTarget(), { matches: dark })
  jest.spyOn(window, "matchMedia").mockReturnValue(query as MediaQueryList)
  return (matches: boolean) => {
    query.matches = matches
    act(() => { query.dispatchEvent(Object.assign(new Event("change"), { matches })) })
  }
}

function bootstrap() {
  const script = document.createElement("script")
  script.textContent = THEME_BOOTSTRAP_SCRIPT
  document.head.appendChild(script)
  script.remove()
}

const html = document.documentElement
const frameKey = "demo-iframe-theme"
beforeEach(() => {
  html.className = "font-variable"
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, "", "/")
})
afterEach(() => jest.restoreAllMocks())

// Run the actual inline script, then mount the provider, checking the same
// precedence and persistence contract at both boundaries.
test.each([
  { name: "top-level URL", url: "dark", embedded: false, session: "light", local: "light", system: false, theme: "dark", resolved: "dark" },
  { name: "embedded URL", url: "light", embedded: true, session: "dark", local: "dark", system: true, theme: "light", resolved: "light" },
  { name: "embedded session", embedded: true, session: "dark", local: "light", system: false, theme: "dark", resolved: "dark" },
  { name: "top-level ignores iframe session", embedded: false, session: "dark", local: "light", system: true, theme: "light", resolved: "light" },
  { name: "invalid URL and invalid iframe session", url: "system", embedded: true, session: "system", local: "dark", system: false, theme: "dark", resolved: "dark" },
  { name: "stored system", embedded: false, local: "system", system: true, theme: "system", resolved: "dark" },
  { name: "invalid stored class", embedded: false, local: "dark injected", system: false, theme: "system", resolved: "light" },
  { name: "no preference", embedded: false, system: true, theme: "system", resolved: "dark" },
])("resolves $name before paint and after mount", ({ embedded, url, session, local, system, theme, resolved }) => {
  mockSystem(system)
  if (embedded) jest.spyOn(window, "top", "get").mockReturnValue(null)
  if (local) localStorage.setItem("theme", local)
  if (session) sessionStorage.setItem(frameKey, session)
  if (url) window.history.replaceState(null, "", `/?theme=${url}`)
  const validUrl = url === "light" || url === "dark"
  const expectedLocal = validUrl && !embedded ? url : local ?? null
  const expectedSession = validUrl && embedded ? url : session ?? null

  for (const initialize of [bootstrap, () => render(<ThemeProvider><Controls /></ThemeProvider>)]) {
    // Prove each path can independently establish the theme and persist a URL.
    html.className = `font-variable ${resolved === "dark" ? "light" : "dark"}`
    if (local) localStorage.setItem("theme", local)
    if (session) sessionStorage.setItem(frameKey, session)
    initialize()
    expect(html.className.split(/\s+/).sort()).toEqual([resolved, "font-variable"].sort())
    expect(localStorage.getItem("theme")).toBe(expectedLocal)
    expect(sessionStorage.getItem(frameKey)).toBe(expectedSession)
  }
  expect(screen.getByRole("status")).toHaveTextContent(`${theme}:${resolved}`)
})

test("hydrates server markup without rewriting the prepainted dark class, hiding the body, or scrolling", async () => {
  mockSystem(false)
  const tree = <StrictMode><ThemeProvider><Controls /></ThemeProvider></StrictMode>
  const container = document.createElement("div")
  container.innerHTML = renderToString(tree)
  const output = container.querySelector("output")
  document.body.appendChild(container)
  localStorage.setItem("theme", "dark")
  bootstrap()
  expect(html).toHaveClass("dark")

  const mutations = jest.fn()
  const observer = new MutationObserver(mutations)
  observer.observe(html, { attributeFilter: ["class"] })
  observer.observe(document.body, { attributeFilter: ["style"] })
  const height = jest.spyOn(document.body, "offsetHeight", "get")
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {})
  const events: boolean[] = []
  const record = (event: Event) => events.push((event as CustomEvent).detail.isDark)
  window.addEventListener("themechange", record)
  const onRecoverableError = jest.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined
  try {
    await act(async () => { root = hydrateRoot(container, tree, { onRecoverableError }) })
    expect(container.querySelector("output")).toBe(output)
    expect(output).toHaveTextContent("dark:dark")
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(mutations).not.toHaveBeenCalled()
    expect(events.length).toBeGreaterThan(0)
    expect(events).not.toContain(false)
    fireEvent.click(screen.getByText("Toggle"))
    await act(async () => {}) // Deliver any mutation records from the toggle.
    expect(events.at(-1)).toBe(false)
    expect(height).not.toHaveBeenCalled()
    expect(scroll).not.toHaveBeenCalled()
    for (const [records] of mutations.mock.calls) {
      expect((records as MutationRecord[]).every(record => record.target !== document.body)).toBe(true)
    }
  } finally {
    observer.disconnect()
    window.removeEventListener("themechange", record)
    await act(async () => root?.unmount())
    container.remove()
  }
})

test("follows live system changes only in system mode and persists manual choices to the provider key", () => {
  const changeSystem = mockSystem(false)
  localStorage.setItem("theme", "dark")
  const { unmount } = render(<ThemeProvider storageKey="custom"><Controls /></ThemeProvider>)
  const output = screen.getByRole("status")
  expect(output).toHaveTextContent("system:light")
  changeSystem(true)
  expect(output).toHaveTextContent("system:dark")
  fireEvent.click(screen.getByText("Toggle"))
  expect(output).toHaveTextContent("light:light")
  expect(localStorage.getItem("custom")).toBe("light")
  changeSystem(false)
  changeSystem(true)
  expect(html).toHaveClass("light")
  fireEvent.click(screen.getByText("Toggle"))
  expect(output).toHaveTextContent("dark:dark")
  expect(localStorage.getItem("custom")).toBe("dark")
  fireEvent.click(screen.getByText("Use system"))
  expect(output).toHaveTextContent("system:dark")
  expect(localStorage.getItem("custom")).toBe("system")
  expect(localStorage.getItem("theme")).toBe("dark")
  unmount()
  changeSystem(false)
  expect(html).toHaveClass("dark")
})

test("a blocked iframe session read still falls back to local preference", () => {
  mockSystem(false)
  localStorage.setItem("theme", "dark")
  jest.spyOn(window, "top", "get").mockReturnValue(null)
  jest.spyOn(window, "sessionStorage", "get").mockImplementation(() => { throw new DOMException("Denied", "SecurityError") })
  bootstrap()
  expect(html).toHaveClass("dark")
  render(<ThemeProvider><Controls /></ThemeProvider>)
  expect(screen.getByRole("status")).toHaveTextContent("dark:dark")
})

test.each([false, true])("blocked storage still allows URL overrides, toggling and system fallback (embedded: %s)", embedded => {
  mockSystem(true)
  if (embedded) jest.spyOn(window, "top", "get").mockReturnValue(null)
  for (const area of ["sessionStorage", "localStorage"] as const) {
    jest.spyOn(window, area, "get").mockImplementation(() => { throw new DOMException("Denied", "SecurityError") })
  }
  bootstrap()
  expect(html).toHaveClass("dark")
  window.history.replaceState(null, "", "/?theme=light")
  bootstrap()
  expect(html).toHaveClass("light")
  render(<ThemeProvider><Controls /></ThemeProvider>)
  expect(screen.getByRole("status")).toHaveTextContent("light:light")
  fireEvent.click(screen.getByText("Toggle"))
  expect(screen.getByRole("status")).toHaveTextContent("dark:dark")
  fireEvent.click(screen.getByText("Use system"))
  expect(screen.getByRole("status")).toHaveTextContent("system:dark")
})