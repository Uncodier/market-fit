import { fireEvent, render, screen } from "@testing-library/react"
import { ContentAiPanel } from "@/app/content/[id]/components/ContentAiPanel"
import { DEFAULT_CONTENT_STYLE } from "@/app/content/[id]/content-item-types"

const resizeObserver = globalThis.ResizeObserver

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

afterAll(() => {
  globalThis.ResizeObserver = resizeObserver
})

function panelProps() {
  return {
    isGenerating: false,
    contentStyle: DEFAULT_CONTENT_STYLE,
    setContentStyle: jest.fn(),
    expertise: "Editing",
    setExpertise: jest.fn(),
    interests: "",
    setInterests: jest.fn(),
    topicsToAvoid: "",
    setTopicsToAvoid: jest.fn(),
    aiPrompt: "Improve clarity",
    setAiPrompt: jest.fn(),
    generateContent: jest.fn(),
  }
}

it("starts with Personalization collapsed and opens it without losing its values", () => {
  render(<ContentAiPanel {...panelProps()} />)
  const personalization = screen.getByRole("button", { name: "Personalization" })

  expect(personalization).toHaveAttribute("aria-expanded", "false")
  expect(screen.queryByDisplayValue("Editing")).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Style Controls" })).toHaveAttribute("aria-expanded", "true")

  fireEvent.click(personalization)
  expect(personalization).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByDisplayValue("Editing")).toBeVisible()
  fireEvent.click(personalization)
  expect(personalization).toHaveAttribute("aria-expanded", "false")
})

it("keeps the send icon on the primary foreground in both states and rejects blank prompts", () => {
  const props = panelProps()
  const { rerender } = render(<ContentAiPanel {...props} aiPrompt=" " />)
  const send = screen.getByRole("button", { name: "Generate Content" })
  expect(send).toBeDisabled()

  rerender(<ContentAiPanel {...props} />)
  expect(send).toBeEnabled()
  expect(send).toHaveClass("text-primary-foreground", "hover:text-primary-foreground")
  expect(send).not.toHaveClass("hover:text-accent-foreground")
  fireEvent.click(send)
  expect(props.generateContent).toHaveBeenCalledTimes(1)
})

it("announces generation and swaps the interactive panel for a non-interactive skeleton", () => {
  const props = panelProps()
  const { rerender } = render(<ContentAiPanel {...props} isGenerating />)

  expect(screen.getByRole("status")).toHaveTextContent("Generating content…")
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()

  rerender(<ContentAiPanel {...props} />)
  expect(screen.queryByRole("status")).not.toBeInTheDocument()
  expect(screen.getByDisplayValue(props.aiPrompt)).toBeVisible()
})