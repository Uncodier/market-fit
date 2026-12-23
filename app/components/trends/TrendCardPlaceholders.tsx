import { Card, CardContent } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { TRENDS_PLATFORMS } from "./trends-presentation"

export function TrendCardPlaceholders() {
  return (
    <>
      {Array.from({ length: TRENDS_PLATFORMS.length * 3 }).map((_, i) => (
        <Card key={i} className="mb-2">
          <CardContent className="p-3">
            <div className="flex items-start justify-between mb-2">
              <div className="flex-1 space-y-1">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
              <Skeleton className="h-4 w-8" />
            </div>
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-16 rounded-full" />
              <Skeleton className="h-3 w-3" />
            </div>
          </CardContent>
        </Card>
      ))}
    </>
  )
}
