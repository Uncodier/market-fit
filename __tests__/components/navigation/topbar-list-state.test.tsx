import { render } from "@testing-library/react"
import { TopBarListState, TopBarPrimaryActionsSlot } from "@/app/components/navigation/topbar-primary-actions"

it("reflects resolved list changes and clears the hint on navigation without occupying the action slot", () => {
  const shell = render(<header data-topbar-action-group><TopBarPrimaryActionsSlot /></header>)
  const page = render(<TopBarListState empty={undefined} />)
  const state = () => shell.container.querySelector("[data-topbar-list-state]")
  expect(state()).toBeNull()
  page.rerender(<TopBarListState empty />)
  expect(state()).toHaveAttribute("data-topbar-list-state", "empty")
  expect(state()).not.toBeVisible()
  expect(shell.container.querySelector("[data-page-primary-actions]")).toBeEmptyDOMElement()
  page.rerender(<TopBarListState empty={false} />)
  expect(state()).toHaveAttribute("data-topbar-list-state", "populated")
  page.unmount()
  expect(state()).toBeNull()
})