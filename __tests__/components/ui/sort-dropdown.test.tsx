import { useState } from "react"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"

it("uses the supplied labels for the collapsed sort tooltip and each keyboard-focused criterion", async () => {
  render(<SortDropdown sortBy="newest" setSortBy={jest.fn()} title="Sort posts" options={[
    { value: "newest", label: "Recently published" }, { value: "oldest", label: "Oldest first" },
  ]} />)
  const trigger = screen.getByRole("button", { name: "Sort posts" })
  act(() => trigger.focus())
  expect(await screen.findByRole("tooltip", { name: "Sort posts: Recently published" })).toBeVisible()
  expect(trigger).not.toHaveAttribute("title")
  fireEvent.keyDown(trigger, { key: "ArrowDown" })
  fireEvent.keyDown(trigger, { key: "ArrowLeft" })
  const option = screen.getByRole("button", { name: "Oldest first" })
  expect(option).toHaveFocus()
  const tip = await screen.findByRole("tooltip", { name: "Oldest first" })
  expect(option).toHaveAttribute("aria-describedby", tip.id)
})

it.each(["ArrowDown", "click", "hover"])("opens on %s and keeps the selection expanded until focus leaves", method => {
  function Toolbar() {
    const [sort, setSort] = useState("newest")
    return <><SortDropdown sortBy={sort} setSortBy={setSort} /><button>Search</button></>
  }
  render(<Toolbar />)
  const control = within(screen.getByRole("group", { name: "Sort by" }))
  const trigger = control.getByRole("button", { name: "Sort by", expanded: false })
  expect(control.getAllByRole("button")).toEqual([trigger])
  expect(trigger).toHaveAttribute("aria-description", "Newest")

  if (method === "ArrowDown") fireEvent.keyDown(trigger, { key: "ArrowDown" })
  else if (method === "click") fireEvent.click(trigger)
  else {
    // jsdom has no PointerEvent constructor; supply the mouse pointer type explicitly.
    const hover = new MouseEvent("pointerover", { bubbles: true })
    Object.defineProperty(hover, "pointerType", { value: "mouse" })
    fireEvent(trigger, hover)
  }
  const newest = control.getByRole("button", { name: "Newest", pressed: true })
  const oldest = control.getByRole("button", { name: "Oldest", pressed: false })
  expect(control.getByRole("button", { name: "Updated", pressed: false })).toBeVisible()
  fireEvent.click(oldest)
  expect(control.getByRole("button", { name: "Oldest", pressed: true })).toHaveFocus()
  expect(newest).toHaveAttribute("aria-pressed", "false")
  act(() => newest.focus())
  expect(oldest).toBeVisible()
  act(() => screen.getByRole("button", { name: "Search" }).focus())
  const collapsed = control.getByRole("button", { name: "Sort by", expanded: false })
  expect(control.getAllByRole("button")).toEqual([collapsed])
  expect(collapsed).toHaveAttribute("aria-description", "Oldest")
})

it("does not offer a sort action when there are no criteria", () => {
  render(<SortDropdown sortBy="newest" setSortBy={jest.fn()} options={[]} />)
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})