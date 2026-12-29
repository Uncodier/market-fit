import { act, fireEvent, render, screen } from "@testing-library/react"
import { SearchInput } from "@/app/components/ui/search-input"

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}))

describe("SearchInput animation state", () => {
  function pointer(target: Element, type: "pointerover" | "pointerout", pointerType = "mouse") {
    fireEvent(target, Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }))
  }

  it("previews on mouse hover without taking focus or expanding on touch", () => {
    render(<><button>Other</button><SearchInput placeholder="Search" /></>)
    const other = screen.getByText("Other")
    other.focus()
    const button = screen.getByRole("button", { name: "Search" })
    pointer(button, "pointerover", "touch")
    expect(button).toBeVisible()
    expect(screen.queryByRole("textbox")).toBeNull()
    pointer(button, "pointerover")
    const input = screen.getByRole("textbox")
    expect(other).toHaveFocus()
    pointer(input, "pointerout")
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("keeps a focused field open after hover and preserves typed text on blur", () => {
    jest.useFakeTimers()
    render(<SearchInput placeholder="Search" />)
    pointer(screen.getByRole("button"), "pointerover")
    const input = screen.getByRole("textbox")
    input.focus()
    pointer(input, "pointerout")
    expect(screen.getByRole("textbox")).toHaveFocus()
    fireEvent.change(input, { target: { value: "Acme" } })
    input.blur()
    act(() => { jest.advanceTimersByTime(150) })
    expect(screen.getByRole("textbox")).toHaveValue("Acme")
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it("reports entry immediately and exit after the blur grace period", () => {
    jest.useFakeTimers()
    const onExpandedChange = jest.fn()

    render(
      <SearchInput
        placeholder="Search catalog..."
        value=""
        containerClassName="w-full"
        onExpandedChange={onExpandedChange}
        onChange={jest.fn()}
      />,
    )

    const input = screen.getByPlaceholderText("Search catalog...")
    const container = input.parentElement?.parentElement?.parentElement

    fireEvent.click(screen.getByRole("button", { name: "Search catalog..." }))

    expect(onExpandedChange).toHaveBeenLastCalledWith(true)
    expect(container).toHaveClass("w-full", "!h-10")
    expect(input).toHaveClass("!h-10")

    fireEvent.blur(input)
    act(() => {
      jest.advanceTimersByTime(150)
    })

    expect(onExpandedChange).toHaveBeenLastCalledWith(false)
    expect(container).toHaveClass("w-10", "!h-10")
  })

  it("reserves the full toolbar button size without flex shrinking", () => {
    render(
      <div data-toolbar-icon-actions="">
        <SearchInput placeholder="Search leads..." value="" onChange={jest.fn()} />
      </div>,
    )

    const button = screen.getByRole("button", { name: "Search leads..." })
    const collapsed = button.closest("[data-toolbar-tooltip-trigger]")?.parentElement

    expect(button).toHaveClass("h-10", "w-10")
    expect(collapsed).toHaveClass("h-10", "w-10", "top-1/2", "-translate-y-1/2")
    expect(collapsed?.parentElement).toHaveClass("!h-10", "w-10", "shrink-0")
  })

  it("reserves the full height of the expanded search in the mobile drawer", () => {
    render(<SearchInput placeholder="Search leads..." alwaysExpanded className="h-10 md:h-9" />)

    const input = screen.getByPlaceholderText("Search leads...")
    const expanded = input.parentElement?.parentElement
    expect(expanded).toHaveClass("inset-y-0")
    for (const element of [input, expanded?.parentElement]) {
      expect(element).toHaveClass("!h-10")
    }
  })

  it("keeps the clear control inside the expanded input in a toolbar", () => {
    const onSearch = jest.fn()
    render(
      <div data-toolbar-icon-actions="">
        <SearchInput placeholder="Search leads..." value="Acme" onSearch={onSearch} />
      </div>,
    )

    const clear = screen.getByRole("button", { name: "Clear search" })
    expect(clear).toHaveAttribute("data-toolbar-icon-action", "off")
    expect(clear).toHaveClass("h-7", "w-7")
    expect(clear).not.toHaveClass("h-10", "w-10")
    expect(clear.parentElement).not.toHaveAttribute("data-automatic-toolbar-tooltip")

    fireEvent.click(clear)
    expect(onSearch).toHaveBeenCalledWith("")
  })
})
