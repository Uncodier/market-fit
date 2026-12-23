import { ReportKpiGrid } from '@/app/components/dashboard/report-layout'
import { Skeleton } from '@/app/components/ui/skeleton'
import { loadingLayout } from '@/app/dashboard/report-loading-layout'
import { getReportSection, isReportId } from '@/app/dashboard/report-sections'
import { ToolbarShape } from './ToolbarShape'

export function ReportShape({ tab, section }: { tab: string | null; section: string | null }) {
  const report = isReportId(tab) ? tab : 'performance'
  const selected = getReportSection(report, section)
  const layout = report === 'overview' && selected === 'activity'
    ? { kpis: 0, groups: [{ columns: 'xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]', panels: [
      { kind: 'chart', height: 'h-[360px]', rows: 0 }, { kind: 'list', rows: 6 },
    ] }] } : loadingLayout(report, selected)
  return <div className="h-full bg-muted/20" data-loading-report={report} data-loading-section={selected}>
    <ToolbarShape />
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-5 md:px-8 md:py-6">
      <Skeleton className="h-4 w-96 max-w-full" />
      {!!layout.kpis && <ReportKpiGrid columns={layout.kpis === 3 ? 3 : 4}>
        {Array.from({ length: layout.kpis }, (_, i) => <div key={i} className="min-h-[104px] space-y-2 rounded-lg border bg-card p-3">
          <Skeleton className="h-4 w-1/2" /><Skeleton className="h-8 w-32 max-w-full" /><Skeleton className="h-4 w-24" />
        </div>)}
      </ReportKpiGrid>}
      {layout.groups.map(({ columns, panels }, i) => <div key={i} className={`grid min-w-0 grid-cols-1 gap-4 ${columns ?? ''}`}>
        {panels.map((panel, j) => <div key={j} data-loading-panel={panel.kind} className="min-w-0 space-y-4 rounded-lg border bg-background p-5">
          <Skeleton className="h-5 w-44 max-w-full" /><Skeleton className="h-3 w-64 max-w-full" />
          {panel.kind === 'chart' ? <Skeleton className={`w-full ${panel.height ?? 'h-64'}`} /> :
            Array.from({ length: panel.rows ?? 5 }, (_, row) => <Skeleton key={row} className="h-8 w-full" />)}
        </div>)}
      </div>)}
    </div>
  </div>
}
