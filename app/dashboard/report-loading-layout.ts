import type { ReportId } from "./report-sections"

type PanelKind = "chart" | "distribution" | "table" | "list"
export type Panel = {
  kind: PanelKind
  height?: string
  rows?: number
  columns?: number
  summary?: number
  footer?: boolean
  bare?: boolean
  stacked?: boolean
  scopeNote?: boolean
  fitViewport?: boolean
}
export type LoadingLayout = {
  kpis?: number
  gap?: string
  groups: { columns?: string; panels: Panel[]; heading?: boolean }[]
  note?: boolean
  details?: boolean
}
const pair = "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
const trend = { kind: "chart", height: "h-[300px] sm:h-[340px]", footer: true } as const
const distribution = { kind: "distribution", height: "h-[300px] sm:h-[340px]", rows: 3 } as const
const table = { kind: "table", rows: 5, columns: 5 } as const

export function loadingLayout(report: ReportId, section: string): LoadingLayout {
  switch (report) {
    case "recruitment": return {
      kpis: 4, details: true, groups: [{ columns: pair, panels: [{ kind: "list", rows: 8 }, { kind: "list", rows: 4 }] }],
    }
    case "performance": return {
      kpis: 4, groups: [{ panels: [{ kind: "chart", height: "h-[300px] sm:h-[360px]", footer: section !== "usage" }] }],
    }
    case "overview":
      if (section === "economics") return {
        kpis: 4, gap: "space-y-5", details: true,
        groups: [{ columns: "xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]", panels: [
          { kind: "chart", height: "h-56 sm:h-64", footer: true },
          { kind: "chart", height: "h-56 sm:h-64", footer: true },
        ] }],
      }
      return { kpis: 4, gap: "space-y-5", groups: [{ panels: [trend] }] }
    case "sales":
      if (section === "categories") return { note: true, details: true, groups: [{ panels: [table] }] }
      return { kpis: 3, details: true, groups: [{ columns: section === "channels" ? pair : undefined,
        panels: section === "channels" ? [trend, distribution] : [trend] }] }
    case "costs":
      if (section === "categories") return { details: true, groups: [{ panels: [table] }] }
      return { kpis: 4, details: true, groups: [{ columns: pair, panels: [
        { kind: "chart", height: "h-72 sm:h-80", footer: true, scopeNote: true },
        { kind: "distribution", height: "h-56 xl:h-80", rows: 5, scopeNote: true },
      ] }] }
    case "analytics":
      if (section === "customers" || section === "leads") return {
        gap: "space-y-5", note: true, details: true,
        groups: Array.from({ length: section === "customers" ? 2 : 1 }, () => ({ panels: [{ ...table, bare: true, columns: 6 }] })),
      }
      return { gap: "space-y-6", details: true, groups: Array.from({ length: 2 }, () => ({
        heading: true, columns: "lg:grid-cols-2", panels: [
          { kind: "distribution", height: "h-56", rows: 4, fitViewport: false }, { kind: "distribution", height: "h-56", rows: 4, fitViewport: false },
        ],
      })) }
    case "traffic":
      if (section === "audience") return { gap: "space-y-6", details: true, groups: [{ columns: "xl:grid-cols-3", panels: [
        { kind: "list", rows: 5 }, { kind: "distribution", stacked: true, rows: 3 }, { kind: "distribution", stacked: true, rows: 3 },
      ] }] }
      if (section === "sessions") return { groups: [{ columns: pair, panels: [
        { kind: "chart", summary: 3, height: "h-[320px] sm:h-[360px]" }, { kind: "table", columns: 3, rows: 6 },
      ] }] }
      return { kpis: 4, gap: "space-y-6", details: true, groups: [{ columns: "xl:grid-cols-2", panels: [
        { kind: "distribution", stacked: true, rows: 3 }, { kind: "distribution", stacked: true, rows: 3 },
      ] }, { columns: pair, panels: [
        { kind: "list", rows: 5 }, { kind: "distribution", stacked: true, rows: 3 },
      ] }] }
    case "social":
      if (section === "posts") return { details: true, groups: [{ panels: [{ ...table, columns: 8, rows: 5 }] }] }
      if (section === "networks") return { details: true, groups: [{ columns: pair, panels: [
        { kind: "list", rows: 3 }, { kind: "list", rows: 5 },
      ] }] }
      return { kpis: 4, details: true, groups: [{ panels: [{ ...trend, summary: 2 }] }] }
  }
}
