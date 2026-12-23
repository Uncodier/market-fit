import { Skeleton } from "@/app/components/ui/skeleton"
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card"

export function BillingInfoSkeleton() {
  return (
    <div className="space-y-8">
      <Card className="border dark:border-white/5 border-black/5 shadow-sm">
        <CardHeader className="px-8 py-6">
          <CardTitle className="text-xl font-semibold">
            <Skeleton className="h-6 w-40" />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-8 px-8 pb-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <Skeleton className="h-10 w-48 mb-2" />
              <Skeleton className="h-4 w-64" />
            </div>
            <Skeleton className="h-10 w-32" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-40 w-full" />
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="border dark:border-white/5 border-black/5 shadow-sm">
        <CardHeader className="px-8 py-6">
          <CardTitle className="text-xl font-semibold">
            <Skeleton className="h-6 w-40" />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-8 px-8 pb-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-32 w-full" />
            ))}
          </div>

          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}
