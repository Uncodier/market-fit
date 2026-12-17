import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps, ReactNode } from "react"
import { InstanceHeader } from "@/app/robots/instance-header"

jest.mock("@/app/components/ui/sticky-header", () => ({
  StickyHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}))
jest.mock("@/app/components/robots/use-robot-tab-previews", () => ({
  useRobotTabPreviews: () => ({ rows: {} }), resolveRobotAvatar: () => null,
}))

it.each([["Settings", "settings"], ["Rename", "rename"]])("uses tab labels for selection and opens %s only from the menu", (label, mode) => {
  const handleTabChange = jest.fn(), setInstanceDialog = jest.fn()
  const props = {
    tabInstances: [{ id: "one", name: "Research" }, { id: "two", name: "Support" }],
    selectedInstanceId: "one", maxVisibleTabs: 2, deletingInstanceIds: new Set(), searchParams: new URLSearchParams(),
    handleTabChange, setInstanceDialog,
  } as unknown as ComponentProps<typeof InstanceHeader>
  render(<InstanceHeader {...props} />)

  fireEvent.click(screen.getByText("Research"))
  fireEvent.mouseDown(screen.getByText("Support"), { button: 0 })
  fireEvent.click(screen.getByText("Support"))
  expect(handleTabChange).toHaveBeenCalledWith("two")
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Support" }), { key: "Enter" })
  expect(setInstanceDialog).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("menuitem", { name: label }))
  expect(setInstanceDialog.mock.calls).toEqual([[{ mode, id: "two" }]])
})