"use client"

import { useEffect, useState } from "react"
import { BaseKpiWidget } from "@/app/components/dashboard/base-kpi-widget"
import { Button } from "@/app/components/ui/button"
import { Users, TrendingUp, BarChart, PieChart } from "@/app/components/ui/icons"
import { useSite } from "@/app/context/SiteContext"

const metrics = [
  ["visitors", "Visitors", Users, "Unique visitors"],
  ["clicks", "Clicks", BarChart, "Click events"],
  ["conversions", "Conversions", TrendingUp, "Leads converted"],
  ["ctr", "Conversion rate", PieChart, "Conversions / visitors"],
] as const

type Totals = Record<typeof metrics[number][0], { current: number }>
interface Props { segmentId: string; startDate?: Date; endDate?: Date }

export function SegmentMetricsWidget({ segmentId }: Props) {
  const siteId = useSite().currentSite?.id
  const [data, setData] = useState<Totals | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!siteId || siteId === "default") return
    const controller = new AbortController()
    const { signal } = controller
    const params = new URLSearchParams({ siteId, segmentId })
    fetch(`/api/segment-metrics?${params}`, { signal }).then(async response => {
      if (!response.ok) throw new Error("Metrics unavailable")
      const totals = await response.json()
      if (!metrics.every(([key]) => Number.isFinite(totals?.[key]?.current))) throw new Error("Incomplete metrics")
      if (!signal.aborted) setData(totals)
    }).catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [segmentId, siteId, attempt])

  if (!siteId || siteId === "default") return null
  return (
    <section aria-label="Performance" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Performance</h2>
        <span className="text-xs text-muted-foreground">All time</span>
      </div>
      {failed ? (
        <div role="alert" className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          Could not load performance metrics.
          <Button size="sm" variant="outline" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>Retry</Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-2 2xl:grid-cols-4">
          {metrics.map(([key, title, Icon, caption]) => (
            <BaseKpiWidget key={key} title={title} icon={<Icon className="h-4 w-4" />} isLoading={!data}
              value={data ? `${data[key].current.toLocaleString()}${key === "ctr" ? "%" : ""}` : "—"}
              changeText={caption} className="shadow-none border-border/70" />
          ))}
        </div>
      )}
    </section>
  )
}