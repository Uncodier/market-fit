import { render, screen } from "@testing-library/react"
import { SWRConfig } from "swr"
import { DashboardRecruitmentTab } from "@/app/dashboard/DashboardRecruitmentTab"
import { ReportExportScope } from "@/app/dashboard/export/ReportExportScope"
import { getReportExportSnapshot } from "@/app/dashboard/export/report-export-store"
import { downloadReportExport } from "@/app/dashboard/export/report-export-csv"
import { recruitmentDemo } from "@/app/hr/recruitment/demo"
import { loadRecruitmentReport } from "@/app/hr/recruitment/actions"
import { recruitmentSummary, reportQuery } from "@/app/hr/recruitment/report"
import { getWorkforceDemo } from "@/lib/demo-data/workforce"

const demo = "demo-saas-en-123"
const data = recruitmentDemo(getWorkforceDemo(demo)!, reportQuery)
let mockSite = demo
let mockBlocked: string[] = []
jest.mock("@/app/hr/recruitment/actions", () => ({ loadRecruitmentReport: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({
  currentSite: { id: mockSite }, requestScope: { actorId: "actor", siteId: mockSite },
}) }))
jest.mock("@/app/context/ScreenAccessContext", () => ({ useScreenAccess: () => ({
  isReady: true, canAccessNavKey: (key: string) => !mockBlocked.includes(key),
}) }))
jest.mock("@/lib/demo-utils", () => ({ getDemoSiteId: () => mockSite.startsWith("demo-") ? mockSite : null }))
jest.mock("@/app/dashboard/export/report-export-csv", () => ({
  ...jest.requireActual("@/app/dashboard/export/report-export-csv"), downloadReportExport: jest.fn(),
}))

beforeEach(() => {
  jest.clearAllMocks()
  mockSite = demo
  mockBlocked = []
})

it("renders shared report cards and exports only the visible aggregate snapshot", () => {
  const { container } = render(<ReportExportScope report="recruitment" section="summary" siteId={demo} siteName="Demo"
    startDate="" endDate="" segmentId="" segmentName=""><DashboardRecruitmentTab siteId={demo} /></ReportExportScope>)
  expect(container.querySelectorAll("[data-report-kpi]")).toHaveLength(4)
  expect(screen.getByText("40%")).toBeVisible()
  expect(screen.getByRole("link", { name: "Screening" })).toHaveAttribute("href", "/hr/applications?stage=Screening")
  expect(screen.getByRole("link", { name: "Talent pool" })).toHaveAttribute("href", "/hr/candidates?stage=Talent")
  expect(screen.getAllByRole("progressbar")).toHaveLength(8)
  expect(loadRecruitmentReport).not.toHaveBeenCalled()
  expect(getReportExportSnapshot()?.ready).toBe(true)
  getReportExportSnapshot()!.download()
  const [csv, filename] = jest.mocked(downloadReportExport).mock.calls[0]
  expect(filename).toContain("recruitment_summary_snapshot.csv")
  expect(csv).toContain('"acceptancePercent","40"')
  expect(csv).toContain('"Screening"')
  expect(csv).not.toMatch(/@|Robin Ray|portal|actor|slug/)
})

it("honors the recruiter role and restricted drill-downs without exposing owner fields", async () => {
  mockSite = "live"
  mockBlocked = ["hrApplications"]
  const summary = recruitmentSummary({ ...data, role: "recruiter" })
  expect(summary).not.toHaveProperty("sent")
  expect(summary).not.toHaveProperty("talent")
  jest.mocked(loadRecruitmentReport).mockResolvedValueOnce(summary)
  render(<SWRConfig value={{ provider: () => new Map() }}><DashboardRecruitmentTab siteId={mockSite} /></SWRConfig>)
  expect(await screen.findByText("Screening")).toBeVisible()
  expect(loadRecruitmentReport).toHaveBeenCalledWith({ site: mockSite, actor: "actor" })
  expect(screen.queryByRole("link", { name: "Screening" })).toBeNull()
  expect(screen.queryByText("Acceptance rate")).toBeNull()
  expect(screen.queryByText("Talent pool")).toBeNull()
})

it("does not read the report when the parent screen is blocked", () => {
  mockSite = "live"
  mockBlocked = ["recruitment"]
  render(<DashboardRecruitmentTab siteId={mockSite} />)
  expect(screen.getByRole("alert")).toHaveTextContent("Recruitment access unavailable")
  expect(loadRecruitmentReport).not.toHaveBeenCalled()
})

it.each(["manager", "approver", "interviewer"] as const)("rejects analytics for %s", role => {
  expect(() => recruitmentSummary({ ...data, role })).toThrow("Recruitment report unavailable")
})