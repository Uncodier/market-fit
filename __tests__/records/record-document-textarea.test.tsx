import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { RecordDocumentTextarea } from "@/app/records/[id]/components/RecordDocumentTextarea"

it("keeps the fallback sizing text in sync with edits, cleared values and record switches", () => {
  function Field({ initial }: { initial: string }) {
    const [value, setValue] = useState(initial)
    return <RecordDocumentTextarea value={value} aria-label="Notes" placeholder="Empty"
      onChange={event => setValue(event.target.value)} />
  }
  const { rerender } = render(<Field key="one" initial="Saved text" />)
  const notes = screen.getByRole("textbox", { name: "Notes" })
  expect(notes.parentElement).toHaveAttribute("data-text", "Saved text")
  for (const value of ["First line\nSecond line\n", ""]) {
    fireEvent.change(notes, { target: { value } })
    expect(notes).toHaveValue(value)
    expect(notes.parentElement).toHaveAttribute("data-text", value || "Empty")
  }
  rerender(<Field key="two" initial="Another record" />)
  expect(screen.getByRole("textbox", { name: "Notes" }).parentElement).toHaveAttribute("data-text", "Another record")
})