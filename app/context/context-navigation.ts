import type { TabItem } from "@/app/components/ui/responsive-tabs-list"

export const strategyCards = {
  goals: [
    { id: "goals-quarterly", field: "goals.quarterly", title: "Quarter Goals" },
    { id: "goals-yearly", field: "goals.yearly", title: "Year Goals" },
    { id: "goals-five-year", field: "goals.fiveYear", title: "5 Year Goals" },
    { id: "goals-ten-year", field: "goals.tenYear", title: "10 Year Goals" },
  ],
  swot: [
    { id: "swot-strengths", field: "swot.strengths", title: "Strengths" },
    { id: "swot-weaknesses", field: "swot.weaknesses", title: "Weaknesses" },
    { id: "swot-opportunities", field: "swot.opportunities", title: "Opportunities" },
    { id: "swot-threats", field: "swot.threats", title: "Threats" },
  ],
} as const

export function isStrategyTab(tab: string): tab is keyof typeof strategyCards {
  return tab === "goals" || tab === "swot"
}

export function strategyCardTitleKey(field: string) {
  return `settings.company.${field}.title`
}

export function getContextTabs(t: (key: string) => string): TabItem[] {
  return [
    { value: "branding", label: t("context.tabs.branding") || "Branding" },
    { value: "marketing", label: t("context.tabs.marketing") || "Marketing" },
    { value: "copywriting", label: t("settings.nav.copySequences") || "Copy Sequences" },
    { value: "customer-journey", label: t("context.nav.customerJourney") || "Customer Journey" },
    { value: "goals", label: t("settings.nav.goals") || "Business Goals" },
    { value: "swot", label: t("settings.nav.swot") || "SWOT Analysis" },
  ]
}