import { Card, CardContent } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { DEAL_STAGES } from "../types"

export const STAGE_BORDER_COLORS: Record<string, string> = {
  prospecting: "border-b-blue-500 dark:border-b-blue-600",
  qualification: "border-b-indigo-500 dark:border-b-indigo-600",
  proposal: "border-b-purple-500 dark:border-b-purple-600",
  negotiation: "border-b-yellow-500 dark:border-b-yellow-600",
  closed_won: "border-b-emerald-500 dark:border-b-emerald-600",
  closed_lost: "border-b-rose-500 dark:border-b-rose-600",
}

const DEAL_SKELETON_CARD_COUNTS = [3, 2, 3, 2, 1, 1]

function DealCardSkeleton() {
  return (
    <Card className="mb-3 border-border/60 shadow-sm">
      <CardContent className="p-3">
        <div className="flex flex-col gap-1.5">
          <div>
            <div className="flex justify-between items-start mb-1.5 gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-12 shrink-0 mt-0.5" />
            </div>
            <div className="flex items-center gap-2 min-h-8">
              <Skeleton className="h-8 w-8 rounded-full shrink-0" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
          <div className="flex items-center justify-between mt-1 pt-2 border-t border-border/40">
            <div className="flex items-center gap-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-5 w-24 rounded border" />
            </div>
            <Skeleton className="h-8 w-8 rounded-full shrink-0" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function DealsKanbanSkeleton() {
  return (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8">
        {DEAL_STAGES.map((stage, columnIndex) => (
          <div key={stage.id} className="w-80 max-w-full min-w-0 flex flex-col">
            <div
              className={cn(
                "bg-background/80 backdrop-blur-sm rounded-t-lg p-3.5 border-b-[3px] border-x border-t shadow-sm",
                STAGE_BORDER_COLORS[stage.id] || "border-b-primary/30"
              )}
            >
              <div className="flex items-center justify-between mb-0.5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-5 w-6 rounded-full" />
              </div>
              <Skeleton className="h-3 w-14 mt-1" />
            </div>
            <div className="bg-muted/30 rounded-b-lg p-3 border-b border-x flex flex-col min-h-[150px]">
              {Array.from({ length: DEAL_SKELETON_CARD_COUNTS[columnIndex] ?? 2 }).map((_, cardIndex) => (
                <DealCardSkeleton key={cardIndex} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
