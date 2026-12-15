import { splitContentInstructions } from "@/app/content/instructions-history"

const notes = "Team notes\n"
const history = "### Original version\n    Title: Given\n    Description: Summary\n    \n    Copy"
const suffix = `\n\n## AI revision history (managed)\n\n${history}`

it("separates editable notes from the exact server-managed suffix", () => {
  expect(splitContentInstructions(notes + suffix)).toEqual({ notes, history, suffix })
})

it("does not split a user-authored heading without a managed history", () => {
  const text = "Notes\n\n## AI revision history (managed)\n\nKeep this text"
  expect(splitContentInstructions(text)).toEqual({ notes: text, history: "", suffix: "" })
})