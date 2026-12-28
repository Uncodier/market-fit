"use client"

import Link from "next/link"
import { useMemo } from "react"
import useSWR from "swr"
import { BaseKpiWidget } from "@/app/components/dashboard/base-kpi-widget"
import { ReportDetails, ReportKpiGrid, ReportSection } from "@/app/components/dashboard/report-layout"
import { ReportState } from "@/app/components/dashboard/report-state"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/components/ui/card"
import { Calendar, Check, FileText, Users } from "@/app/components/ui/icons"
import { Progress } from "@/app/components/ui/progress"
import { useScreenAccess } from "@/app/context/ScreenAccessContext"
import { useSite } from "@/app/context/SiteContext"
import { loadRecruitmentReport } from "@/app/hr/recruitment/actions"
import { recruitmentDemo } from "@/app/hr/recruitment/demo"
import { destinations, sectionsFor, type Section } from "@/app/hr/recruitment/destinations"
import type { Filters } from "@/app/hr/recruitment/model"
import { recruitmentSummary, reportQuery } from "@/app/hr/recruitment/report"
import { getWorkforceDemo } from "@/lib/demo-data/workforce"
import { getDemoSiteId } from "@/lib/demo-utils"
import { useReportExportResource } from "./export/ReportExportScope"
import { ReportLoading } from "./ReportLoading"

type Summary = ReturnType<typeof recruitmentSummary>
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 })

export function DashboardRecruitmentTab({ siteId }: { siteId: string }) {
  const { currentSite, requestScope, workspaceAccessLost, error, isLoading } = useSite()
  const access = useScreenAccess()
  const selected = getDemoSiteId()
  const demo = useMemo(() => {
    const sample = selected === siteId ? getWorkforceDemo(siteId) : null
    return sample ? recruitmentSummary(recruitmentDemo(sample, reportQuery)) : null
  }, [siteId, selected])
  const loading = isLoading || (!demo && access.screenScopeStatus === "loading")
  const actor = demo ? siteId : requestScope?.siteId === siteId ? requestScope.actorId : undefined
  const allowed = !loading && !error && !workspaceAccessLost && currentSite?.id === siteId &&
    (!!demo || (!selected && access.isReady && access.canAccessNavKey("recruitment") && access.canAccessNavKey("reportRecruitment")))
  const key = allowed && actor ? ["recruitment-summary", siteId, actor] as const : null
  const result = useSWR(demo ? null : key, ([, site, actor]) => loadRecruitmentReport({ site, actor }), {
    revalidateOnFocus: true, dedupingInterval: 2000, keepPreviousData: false, shouldRetryOnError: false,
  })
  const data = demo ?? result.data
  const pending = loading || result.isLoading || result.isValidating
  useReportExportResource(key, data, !!data && !pending && !result.error)

  if (pending) return <ReportLoading report="recruitment" section="summary" />
  if (!key) return <ReportState state="error" message="Recruitment access unavailable." />
  if (result.error || !data) return <ReportState state="error" message="Unable to load the recruitment report. Check your access and try again."
    onRetry={() => void result.mutate()} />
  return <RecruitmentSummary data={data} allowed={sectionsFor(data.role, demo ? undefined : access.canAccessNavKey)} />
}

function RecruitmentSummary({ data, allowed }: { data: Summary; allowed: Section[] }) {
  function link(label: string, section: Section, stage?: Filters["stage"]) {
    if (!allowed.includes(section)) return label
    return <Link href={destinations[section].href + (stage ? `?stage=${stage}` : "")}
      className="hover:underline after:absolute after:inset-0 after:z-10 after:rounded-lg">{label}</Link>
  }
  return <ReportSection title="Recruitment summary" embedded>
    <ReportKpiGrid>
      <BaseKpiWidget title="Applications" icon={<Users className="size-4" />} value={number.format(data.applications)}
        changeText="" customStatus={link("All openings", "Applications")} className="relative" isLoading={false} />
      <BaseKpiWidget title="Upcoming interviews" icon={<Calendar className="size-4" />} value={number.format(data.scheduled)}
        changeText="" customStatus={link("Interview schedule", "Interviews")} className="relative" isLoading={false} />
      <BaseKpiWidget title="Feedback due" icon={<FileText className="size-4" />} value={number.format(data.feedback)}
        changeText="" customStatus={link("Awaiting evaluation", "Interviews", "Interview")} className="relative" isLoading={false} />
      <BaseKpiWidget title="Hires" icon={<Check className="size-4" />} value={number.format(data.hires)}
        changeText="" customStatus={link("Hired applications", "Applications", "Hired")} className="relative" isLoading={false} />
    </ReportKpiGrid>
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">Applications by current stage</CardTitle>
          <CardDescription>Share of applications to openings</CardDescription>
        </CardHeader>
        <CardContent>
          {data.applications ? <ul className="divide-y">{data.stages.map(({ stage, count }) => {
            const share = 100 * count / data.applications
            return <li key={stage} className="relative flex items-center gap-3 py-3 text-sm tabular-nums">
              <span className="w-20">{link(stage, "Applications", stage)}</span>
              <Progress aria-label={stage} value={share} className="h-2 min-w-0 flex-1" />
              <strong className="min-w-6 text-right">{number.format(count)}</strong>
              <span className="w-14 text-right text-muted-foreground">{number.format(share)}%</span>
            </li>
          })}</ul> : <ReportState state="empty" message="Applications will appear here as candidates apply." />}
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">Hiring outcomes</CardTitle>
          <CardDescription>From application to confirmed hire</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="divide-y text-sm [&>div]:relative [&>div]:flex [&>div]:justify-between [&>div]:gap-3 [&>div]:py-3 [&_dd]:font-semibold [&_dd]:tabular-nums">
            <div><dt>{link("Average days to hire", "Applications", "Hired")}</dt><dd>{data.avgDays === null ? "—" : number.format(data.avgDays)}</dd></div>
            {data.role === "owner" && <>
              <div><dt>{link("Offers sent", "Offers")}</dt><dd>{number.format(data.sent)}</dd></div>
              <div><dt>{link("Offers accepted", "Offers")}</dt><dd>{number.format(data.accepted)}</dd></div>
              <div><dt>{link("Acceptance rate", "Offers")}</dt><dd>{data.acceptancePercent === null ? "—" : `${data.acceptancePercent}%`}</dd></div>
            </>}
          </dl>
          {data.role === "owner" && <div className="relative mt-4 rounded-lg bg-muted/50 p-4 text-sm">
            <div className="flex justify-between gap-3 font-medium">{link("Talent pool", "Candidates", "Talent")}<span className="tabular-nums">{number.format(data.talent)}</span></div>
            <p className="mt-1 text-xs text-muted-foreground">Submissions without an opening are counted separately.</p>
          </div>}
        </CardContent>
      </Card>
    </div>
    <ReportDetails>
      <p>Each application counts once in its current stage. The bars show where applications are now, not conversion between stages.</p>
      <p>Upcoming interviews include ongoing appointments. Feedback is due after an interview ends if the application is still in Interview and no rating has been recorded.</p>
      <p>Average days to hire measures elapsed time from submission to hire. A dash indicates no available average.</p>
      {data.role === "owner" && <p>Acceptance rate is the share of applications with a sent offer that had an offer accepted. A dash means no offers were sent.</p>}
    </ReportDetails>
  </ReportSection>
}