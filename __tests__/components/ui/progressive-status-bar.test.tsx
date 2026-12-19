import { fireEvent, render, screen, within } from "@testing-library/react"
import {
  ProgressiveStatusBar,
  type ProgressiveStatusBarProps,
} from "@/app/components/ui/progressive-status-bar"

type Status = "new" | "contacted" | "qualified" | "converted" | "lost" | "won"

const FORWARD_PATH: Status[] = ["new", "contacted", "qualified", "converted"]
const OUTCOMES: Status[] = ["lost", "won"]
const STYLES: Record<Status, string> = {
  new: "bg-blue-100",
  contacted: "bg-yellow-100",
  qualified: "bg-indigo-100",
  converted: "bg-green-100",
  lost: "bg-gray-100",
  won: "bg-emerald-100",
}
const LABELS: Record<Status, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  converted: "Converted",
  lost: "Lost",
  won: "Won",
}

function renderBar(overrides: Partial<ProgressiveStatusBarProps<Status>> = {}) {
  const onChange = jest.fn()
  const result = render(
    <ProgressiveStatusBar
      current="contacted"
      forwardPath={FORWARD_PATH}
      outcomes={OUTCOMES}
      styles={STYLES}
      labels={LABELS}
      onChange={onChange}
      {...overrides}
    />
  )
  // jsdom does not apply Tailwind media queries, so both responsive views exist.
  const desktop = result.container.querySelector<HTMLElement>('.hidden.md\\:flex')!
  const mobile = result.container.querySelector<HTMLElement>('.md\\:hidden')!
  expect(desktop).toBeInTheDocument()
  expect(mobile).toBeInTheDocument()
  return { ...result, onChange, desktop: within(desktop), mobile: within(mobile) }
}

describe("ProgressiveStatusBar", () => {
  it("fills segments through the current stage in both layouts", () => {
    const { desktop, mobile } = renderBar({ current: "contacted" })

    expect(desktop.getByRole("button", { name: "Contacted" })).toHaveAttribute("aria-current", "step")
    const compact = mobile.getByRole("button").nextElementSibling!.children
    expect(compact).toHaveLength(FORWARD_PATH.length)
    FORWARD_PATH.forEach((stage, index) => {
      const color = index <= 1 ? "bg-emerald-500" : "bg-border"
      expect(desktop.getByText(LABELS[stage]).querySelector("span")).toHaveClass(color)
      expect(compact[index]).toHaveClass(color)
    })
  })

  it("separates outcome actions and clears progress after a loss", () => {
    const { desktop, onChange } = renderBar({ current: "lost", failureOutcomes: ["lost"], successOutcomes: ["won"] })

    expect(desktop.getByText("Lost")).toHaveAttribute("aria-current", "step")
    expect(desktop.getByText("Lost")).toHaveClass("bg-red-700")
    expect(desktop.getByText("New").querySelector("span")).toHaveClass("bg-border")
    fireEvent.click(desktop.getByRole("button", { name: "Won" }))
    expect(onChange).toHaveBeenCalledWith("won")
  })

  it("marks the forward path as past when the current status is a success outcome", () => {
    const { desktop } = renderBar({ current: "won", successOutcomes: ["won"] })

    for (const stage of FORWARD_PATH) {
      expect(desktop.getByText(LABELS[stage]).querySelector("span")).toHaveClass("bg-emerald-500")
    }
    expect(desktop.getByText("Won")).toHaveAttribute("aria-current", "step")
  })

  it("does not call onChange for disabled statuses", () => {
    const { onChange, desktop } = renderBar({
      current: "new",
      disabledStatuses: ["contacted"],
    })

    fireEvent.click(desktop.getByText("Contacted"))
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.click(desktop.getByText("Qualified"))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("qualified")
  })

  it("does not call onChange when the bar is fully disabled", () => {
    const { onChange, desktop } = renderBar({ disabled: true })

    fireEvent.click(desktop.getByText("Qualified"))
    fireEvent.click(desktop.getByText("Lost"))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not reselect the current status', () => {
    const { onChange, desktop } = renderBar()
    fireEvent.click(desktop.getByText('Contacted'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('enforces disabled statuses and selects enabled outcomes in the mobile menu', () => {
    const { onChange, mobile } = renderBar({ disabledStatuses: ['qualified'] })
    fireEvent.keyDown(mobile.getByText('Contacted'), { key: 'Enter' })
    const qualified = screen.getByRole('menuitem', { name: 'Qualified' })
    expect(qualified).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(qualified)
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Won' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('won')
  })
})
