import { fireEvent, render, screen } from "@testing-library/react"
import { RecordManyRelationInput } from "@/app/records/components/RecordManyRelationInput"
import { MAX_RELATION_IDS } from "@/app/records/lib/relation-values"

const options = [{ id: "a", label: "Accounts" }, { id: "b", label: "Branches" }]

it("adds an existing category without replacing earlier links and lets each link be removed", () => {
  const onChange = jest.fn()
  const props = { label: "Categories", options, onChange }
  const { rerender } = render(<RecordManyRelationInput {...props} ids={["a"]} />)
  fireEvent.click(screen.getByRole("combobox"))
  expect(screen.queryByRole("option", { name: "Accounts" })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("option", { name: "Branches" }))
  expect(onChange).toHaveBeenLastCalledWith(["a", "b"])
  rerender(<RecordManyRelationInput {...props} ids={["a", "b"]} />)
  fireEvent.click(screen.getByRole("button", { name: "Remove Accounts from Categories" }))
  expect(onChange).toHaveBeenLastCalledWith(["b"])
})

it("disables additions at the limit but allows removing an unavailable target", () => {
  const ids = Array.from({ length: MAX_RELATION_IDS }, (_, index) => `saved-${index}`)
  const onChange = jest.fn()
  render(<RecordManyRelationInput label="Categories" options={[]} ids={ids} onChange={onChange} />)
  expect(screen.getByRole("combobox")).toBeDisabled()
  fireEvent.click(screen.getByRole("button", { name: "Remove saved-0 from Categories" }))
  expect(onChange).toHaveBeenLastCalledWith(ids.slice(1))
})