import { Card, CardContent } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { CONTENT_STATUSES } from "../content-statuses"

export function ContentSkeleton() {
  return (
    <div className="w-full min-w-0 pb-4">
      <div className="grid grid-flow-col auto-cols-fr items-start gap-4">
        {CONTENT_STATUSES.map(status => (
          <div key={status.id} data-status={status.id} className="min-w-0 flex flex-col">
            <div className="bg-background rounded-t-md p-3 border-b border-x border-t flex-none">
              <div className="flex min-h-6 items-center justify-between">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-5 w-8" />
              </div>
            </div>
            <div className="bg-muted/30 rounded-b-md border-b border-x p-2">
              {Array.from({ length: 3 }).map((_, j) => (
                <Card key={j} className="mb-2">
                  <CardContent className="p-3">
                    <div className="flex items-start justify-between">
                      <Skeleton className="h-4 w-20" />
                      <Skeleton className="h-4 w-16" />
                    </div>
                    <Skeleton className="h-5 w-full mt-2" />
                    <Skeleton className="h-4 w-3/4 mt-1" />
                    <div className="flex items-center justify-between mt-3">
                      <Skeleton className="h-4 w-16" />
                      <Skeleton className="h-4 w-20" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
