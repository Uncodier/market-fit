"use client"

import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { BarChart } from "@/app/components/ui/icons"

export function ReportState({
  state, message, onRetry,
}: {
  state: "loading" | "empty" | "error"
  message: string
  onRetry?: () => void
}) {
  if (state === 'empty') return <div role="status" className="w-full">
    <EmptyCard variant="fancy" icon={<BarChart />} title="No data to display" description={message}
      showShadow={false} contentClassName="min-h-0 py-6" />
  </div>
  return (
    <div role={state === "error" ? "alert" : "status"} className="flex min-h-32 flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
      {state === "error" && onRetry && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>Retry</Button>
      )}
    </div>
  )
}