import { Skeleton } from "@/app/components/ui/skeleton"
import { Card, CardContent } from "@/app/components/ui/card"

export function ExperimentRowSkeleton() {
  return (
    <Card className="border border-border overflow-hidden">
      <div className="flex items-center">
        <CardContent className="flex-1 p-4 w-full overflow-x-auto">
          <div className="flex items-start gap-4 min-w-[1000px]">
            <div className="w-[500px] min-w-[500px] pr-2 flex-grow space-y-2">
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-full" />
            </div>
            <div className="w-[120px] min-w-[120px] flex-shrink-0">
              <Skeleton className="h-4 w-full mb-2" />
              <Skeleton className="h-4 w-3/4 mx-auto" />
            </div>
            <div className="w-[100px] min-w-[100px] flex-shrink-0">
              <Skeleton className="h-4 w-full mb-2" />
              <Skeleton className="h-4 w-2/3 mx-auto" />
            </div>
            <div className="w-[120px] min-w-[120px] flex-shrink-0 hidden lg:block">
              <Skeleton className="h-4 w-full mb-2" />
              <Skeleton className="h-4 w-2/3 mx-auto" />
            </div>
            <div className="w-[100px] min-w-[100px] flex-shrink-0">
              <Skeleton className="h-4 w-full mb-2" />
              <div className="flex items-center justify-center gap-0.5">
                <Skeleton className="h-4 w-10" />
                <Skeleton className="h-5 w-10 rounded-full flex-shrink-0 ml-1" />
              </div>
            </div>
          </div>
        </CardContent>
      </div>
    </Card>
  )
}
