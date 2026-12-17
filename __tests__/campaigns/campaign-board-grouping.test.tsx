import "@testing-library/jest-dom"
import { fireEvent, render, screen } from "@testing-library/react"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { CampaignsKanban } from "@/app/campaigns/components/CampaignsKanban"
import type { Campaign } from "@/app/types"
import { navigateToCampaign, navigateToRequirement } from "@/lib/navigation/navigation-helpers"

jest.mock("@/lib/navigation/navigation-helpers", () => ({ navigateToCampaign: jest.fn(), navigateToRequirement: jest.fn() }))

const campaigns: Campaign[] = ["Launch partner", "Fall tour", "Summer tour", "Launch event"].map((title, i) => ({
  id: `campaign-${i}`, title, description: "Campaign brief", priority: i % 2 ? "high" : "low", status: "active",
  type: i < 2 ? "publicRelations" : "events", revenue: { actual: 0, projected: 0, estimated: 0, currency: "USD" },
  budget: { allocated: 0, remaining: 0, currency: "USD" }, assignees: 0, issues: 0, siteId: "site", userId: "actor",
  dueDate: "", createdAt: "2026-01-01", updatedAt: "2026-01-01",
}))
const requirements = [{ id: "brief", title: "Review partner brief", campaign_requirements: [{ campaign_id: campaigns[0].id }] }]

function board(searchQuery = "") {
  return <LocalizationProvider preferredLocale="en">
    <CampaignsKanban campaigns={campaigns} requirements={requirements} siteId="site" searchQuery={searchQuery} />
  </LocalizationProvider>
}

const scrollIntoView = HTMLElement.prototype.scrollIntoView
beforeAll(() => { HTMLElement.prototype.scrollIntoView = jest.fn() })
afterAll(() => { HTMLElement.prototype.scrollIntoView = scrollIntoView })

it("regroups visible campaigns and keeps the native collapse, requirement, and scoped navigation actions", () => {
  const { rerender } = render(board())
  expect(screen.getByText("Public Relations")).toBeVisible()
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Group by" }), { key: "Enter" })
  expect(screen.getAllByRole("option").map(el => el.textContent)).toEqual(["Campaign Type", "Priority"])
  fireEvent.click(screen.getByRole("option", { name: "Priority" }))
  expect(screen.queryByText("Public Relations")).not.toBeInTheDocument()
  fireEvent.click(screen.getByText("High", { exact: true }))
  expect(screen.queryByText("Fall tour")).not.toBeInTheDocument()
  expect(screen.getByText("Launch partner")).toBeVisible()

  fireEvent.click(screen.getByRole("button", { name: /1 pending/i }))
  fireEvent.click(screen.getByText("Review partner brief"))
  expect(navigateToRequirement).toHaveBeenCalledWith(expect.objectContaining({ requirementId: "brief" }))
  expect(navigateToCampaign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Launch partner"))
  expect(navigateToCampaign).toHaveBeenCalledWith(expect.objectContaining({ campaignId: campaigns[0].id,
    origin: { siteId: "site", rows: [expect.objectContaining({ id: campaigns[0].id }), expect.objectContaining({ id: campaigns[2].id })] },
  }))

  rerender(board("partner"))
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  expect(screen.getByText("Public Relations")).toBeVisible()
  expect(screen.queryByText("Summer tour")).not.toBeInTheDocument()
})