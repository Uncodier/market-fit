"use client"

import { InlineOptionSelector, type InlineOption } from "@/app/components/ui/inline-option-selector"
import { LayoutGrid, TableRows, CalendarIcon, DiagramView } from "@/app/components/ui/icons"

export type ViewType = "table" | "kanban" | "calendar" | "graph"

export function LayoutViewSelector<T extends string>({ currentView, onViewChange, options, label = "View options" }: {
  currentView: T
  onViewChange: (view: T) => void
  options: readonly InlineOption<T>[]
  label?: string
}) {
  return <InlineOptionSelector kind="view" label={label} value={currentView} onChange={onViewChange} options={options} />
}

interface ViewSelectorProps {
  currentView: ViewType
  onViewChange: (view: ViewType) => void
  showCalendar?: boolean
  showGraph?: boolean
  labels?: Partial<Record<ViewType, string>>
}

export function ViewSelector({ currentView, onViewChange, showCalendar, showGraph, labels }: ViewSelectorProps) {
  const options: InlineOption<ViewType>[] = [
    { value: "table", label: labels?.table ?? "Table view", icon: TableRows },
    { value: "kanban", label: labels?.kanban ?? "Kanban view", icon: LayoutGrid },
  ]
  if (showCalendar) options.push({ value: "calendar", label: labels?.calendar ?? "Calendar view", icon: CalendarIcon })
  if (showGraph) options.push({ value: "graph", label: labels?.graph ?? "Graph view", icon: DiagramView })
  return <LayoutViewSelector currentView={currentView} onViewChange={onViewChange} options={options} />
}
