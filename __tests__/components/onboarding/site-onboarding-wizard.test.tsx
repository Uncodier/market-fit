import { fireEvent, render, screen } from "@testing-library/react"
import { SiteOnboarding } from "@/app/components/onboarding/site-onboarding"

jest.mock("@/app/components/skills/mcp-agent-skill-setup", () => ({ McpAgentSkillSetup: () => null }))

beforeAll(() => {
  window.ResizeObserver = jest.fn(() => ({ observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() }))
})

function start() {
  const props = { onComplete: jest.fn(), onNavigate: jest.fn() }
  const view = render(<SiteOnboarding {...props} />)
  fill("My Amazing Project", "Workshop")
  fill("https://mysite.com", "workshop.example")
  return { ...props, succeed: () => view.rerender(<SiteOnboarding {...props} isSuccess />) }
}

function fill(placeholder: string, value: string) {
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } })
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }))
}

it("skips untouched editor rows and omits them from the submitted project", () => {
  const { onComplete } = start()
  click("Next")
  click("Add Business Hours Schedule")
  click("Skip")
  click("Add Location")
  click("Skip")
  click("Skip") // Company information
  click("Add Product")
  click("Add Service")
  click("Skip")
  click("Create Project")
  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    business_hours: [], locations: [], products: [], services: [],
  }))
})

it("keeps an edited unnamed schedule and an unnamed priced service, routing Summary to the earliest error", async () => {
  const { onComplete } = start()
  click(/Business Hours \(Optional\)/)
  click("Add Business Hours Schedule")
  fireEvent.click(screen.getByRole("switch", { name: "Monday" }))
  click("Next")
  expect(await screen.findByText("Name is required")).toBeVisible()
  click(/Products & Services \(Optional\)/)
  click("Add Service")
  fireEvent.change(screen.getByLabelText("Cost ($)"), { target: { value: "35" } })
  click(/Summary Review/)
  click("Create Project")
  expect(screen.getByPlaceholderText("e.g., Main Office, Europe Branch")).toBeVisible()
  expect(onComplete).not.toHaveBeenCalled()
  fill("e.g., Main Office, Europe Branch", "Winter")
  click(/Summary Review/)
  click("Create Project")
  expect(screen.getByPlaceholderText("Service name")).toBeVisible()
  expect(onComplete).not.toHaveBeenCalled()
  fill("Service name", "Consultation")
  click("Next")
  click("Create Project")
  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    business_hours: [expect.objectContaining({ name: "Winter", days: expect.objectContaining({ monday: expect.objectContaining({ enabled: false }) }) })],
    services: [expect.objectContaining({ name: "Consultation", cost: 35 })],
  }))
})

it("requires names for a filled location and restriction address but ignores an empty sibling address", async () => {
  const { onComplete } = start()
  click(/Locations \(Optional\)/)
  click("Add Location")
  fill("City", "Leeds")
  click("Next")
  expect(await screen.findByText("Name is required")).toBeVisible()
  fill("e.g., HQ, Branch Office", "HQ")
  fireEvent.click(screen.getByRole("switch"))
  click("Add Included Address")
  click("Add Excluded Address")
  fireEvent.change(screen.getAllByPlaceholderText("ZIP")[0], { target: { value: "LS1" } })
  click(/Summary Review/)
  click("Create Project")
  expect(onComplete).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue("LS1")).toBeVisible()
  fill("Address name (e.g., Mexico)", "City centre")
  click("Next")
  click(/Summary Review/)
  click("Create Project")
  expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({
    locations: [expect.objectContaining({ name: "HQ", city: "Leeds", restrictions: {
      enabled: true, included_addresses: [expect.objectContaining({ name: "City centre", zip: "LS1" })], excluded_addresses: [],
    } })],
  }))
})

it("prevents re-entry to the submitted form while leaving success destinations usable", () => {
  const { succeed, onComplete, onNavigate } = start()
  click(/Summary Review/)
  click("Create Project")
  succeed()
  const summary = screen.getByRole("button", { name: /Summary Review/ })
  expect(summary).toBeDisabled()
  fireEvent.click(summary)
  expect(screen.queryByRole("button", { name: "Create Project" })).not.toBeInTheDocument()
  click("Go to Dashboard")
  expect(onNavigate).toHaveBeenCalledWith("/dashboard")
  expect(onComplete).toHaveBeenCalledTimes(1)
})