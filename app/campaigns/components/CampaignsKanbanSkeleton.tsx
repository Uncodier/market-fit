import { Card } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"

export function CampaignsKanbanSkeleton() {
  return (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <div className="flex w-max min-w-full items-start gap-6 px-4 md:px-8 pb-8">
        {[1, 2, 3, 4, 5].map((columnIndex) => (
          <div key={columnIndex} className="flex flex-col w-[320px] max-w-full min-w-0">
              <div className="bg-background rounded-t-md p-3 border-b border-x border-t">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-5 w-6 rounded-full" />
                </div>
              </div>
              <div className="bg-muted/30 rounded-b-md border-b border-x p-2 space-y-3 min-h-[150px]">
                {[1, 2, 3].map((cardIndex) => (
                  <Card key={cardIndex} className="mb-3 p-3 space-y-3">
                    <Skeleton className="h-4 w-[60%]" />
                    <Skeleton className="h-3 w-[90%]" />
                    <Skeleton className="h-8 w-full rounded-md" />
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
  )
}
