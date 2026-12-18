import type { ReactNode } from "react"

export function ToolbarSelectionCount({ children }: { children: ReactNode }) {
  return <span role="status" className="whitespace-nowrap text-xs font-semibold text-foreground">{children}</span>
}