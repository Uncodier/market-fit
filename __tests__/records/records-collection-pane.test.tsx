import { render, screen } from "@testing-library/react"
import { RecordsCollectionPane } from "@/app/records/components/RecordsCollectionPane"

it("updates the chrome clearance when the toolbar wraps, and removes it outside the table", () => {
  const original = globalThis.ResizeObserver
  const disconnect = jest.fn()
  let measure = () => {}
  let measured: Element | undefined
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { measure = () => callback([], this) }
    observe(target: Element) { measured = target }
    unobserve() {}
    disconnect = disconnect
  }
  try {
    const props = { table: true, sidebarOpen: true, artifact: false, label: "Records", scrollRef: null, toolbar: <button>Filters</button> }
    const { rerender } = render(<RecordsCollectionPane {...props}>Body</RecordsCollectionPane>)
    const host = screen.getByRole("region").parentElement!
    expect(measured).toContainElement(screen.getByRole("button"))
    jest.spyOn(measured!, "getBoundingClientRect").mockReturnValue({ height: 96 } as DOMRect)
    measure()
    expect(host.style.getPropertyValue("--records-toolbar-height")).toBe("96px")
    rerender(<RecordsCollectionPane {...props} table={false}>Board</RecordsCollectionPane>)
    expect(disconnect).toHaveBeenCalled()
    expect(host.style.getPropertyValue("--records-toolbar-height")).toBe("")
    expect(screen.queryByRole("region")).toBeNull()
  } finally { globalThis.ResizeObserver = original }
})