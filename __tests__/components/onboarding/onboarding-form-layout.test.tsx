import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SiteOnboarding } from "@/app/components/onboarding/site-onboarding"

jest.mock("@/app/components/skills/mcp-agent-skill-setup", () => ({
  McpAgentSkillSetup: () => null,
}))

function setCompactLayout(isCompact: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: query.includes("prefers-reduced-motion") || (isCompact && query.includes("max-width")),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }))
  window.requestAnimationFrame = (callback) => {
    callback(0)
    return 0
  }
  Element.prototype.scrollIntoView = jest.fn()
}

function fillBasicInformation() {
  fireEvent.change(screen.getByPlaceholderText("My Amazing Project"), {
    target: { value: "Acme Project" },
  })
  fireEvent.change(screen.getByPlaceholderText("https://mysite.com"), {
    target: { value: "acme.example" },
  })
}

it("keeps one step expanded and opens Business Hours inline on compact screens", async () => {
  setCompactLayout(true)
  render(<SiteOnboarding hasExistingSites onComplete={jest.fn()} onNavigate={jest.fn()} />)

  const basicStep = screen.getByRole("button", { name: /Basic Information/ })
  const businessHours = screen.getByRole("button", { name: /Business Hours/ })
  expect(basicStep).toHaveAttribute("aria-expanded", "true")
  expect(businessHours).toBeDisabled()
  expect(screen.queryByText(/AI Focus Mode|Marketing \(Optional\)/)).not.toBeInTheDocument()

  fillBasicInformation()
  fireEvent.click(businessHours)
  expect(basicStep).toHaveAttribute("aria-expanded", "false")
  expect(businessHours).toHaveAttribute("aria-expanded", "true")
  expect(await screen.findByRole("button", { name: "Skip" })).toBeVisible()
})

it("reviews and submits the shortened desktop flow with editable company information", async () => {
  setCompactLayout(false)
  const onComplete = jest.fn()
  const onNavigate = jest.fn()
  const { rerender } = render(<SiteOnboarding hasExistingSites onComplete={onComplete} onNavigate={onNavigate} />)

  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  expect(screen.queryByText(/AI Focus Mode|Marketing \(Optional\)/)).not.toBeInTheDocument()
  fillBasicInformation()
  fireEvent.click(screen.getByRole("button", { name: "Next" }))

  for (const step of ["Business Hours", "Locations", "Company Information", "Products & Services"]) {
    expect(await screen.findByRole("heading", { name: `${step} (Optional)` })).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: "Skip" }))
  }

  expect(await screen.findByRole("heading", { name: "Summary" })).toBeVisible()
  expect(screen.queryByText(/AI Focus Mode|Marketing/)).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: /6 Summary/ })).toBeVisible()
  expect(screen.getByRole("button", { name: /7 Next Steps/ })).toBeDisabled()

  fireEvent.click(screen.getByRole("button", { name: "Edit Company Information" }))
  expect(screen.getByText("Company Size")).toBeVisible()
  expect(screen.getByText("Industry")).toBeVisible()
  expect(screen.queryByText(/Business Goals|SWOT/)).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText("About Your Company"), {
    target: { value: "Independent retailer" },
  })
  fireEvent.click(screen.getByRole("button", { name: "Next" }))
  expect(await screen.findByRole("heading", { name: "Products & Services (Optional)" })).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  expect(screen.getByLabelText("About Your Company")).toHaveValue("Independent retailer")
  fireEvent.click(screen.getByRole("button", { name: /Summary Review & create/ }))
  fireEvent.click(screen.getByRole("button", { name: "Create Project" }))
  await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    name: "Acme Project",
    url: "https://acme.example",
    about: "Independent retailer",
  }))
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty("focusMode")
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty("goals")
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty("swot")
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty("marketing_budget")
  expect(onComplete.mock.calls[0][0]).not.toHaveProperty("marketing_channels")

  rerender(<SiteOnboarding hasExistingSites onComplete={onComplete} onNavigate={onNavigate} isSuccess />)
  expect(await screen.findByRole("heading", { name: "Next Steps" })).toBeVisible()
  for (const [label, destination] of [
    ["Go to Dashboard", "/dashboard"],
    ["Configure Channels", "/settings?tab=channels"],
    ["Connect Social Accounts", "/settings?tab=social"],
    ["Connect Ad Accounts", "/settings?tab=ads-connectors"],
  ]) {
    const action = screen.getByRole("button", { name: label })
    expect(action).toBeVisible()
    expect(action).toHaveAttribute("type", "button")
    fireEvent.click(action)
    expect(onNavigate).toHaveBeenLastCalledWith(destination)
  }
  expect(onComplete).toHaveBeenCalledTimes(1)
})
