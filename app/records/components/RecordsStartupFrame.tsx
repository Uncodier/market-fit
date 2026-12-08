import type { ReactNode } from "react"
import { Skeleton } from "@/app/components/ui/skeleton"
import { RecordsTableSkeleton } from "./RecordsTableSkeleton"

/** Read-only frame shown before the interactive Records page can mount. */
export function RecordsStartupFrame({ children }: { children?: ReactNode }) {
  return <div className="relative flex min-h-[calc(100dvh-var(--topbar-height,64px))] bg-card motion-reduce:[&_.animate-pulse]:animate-none">
    <div aria-hidden="true" className="hidden w-[319px] shrink-0 space-y-4 border-r p-4 xl:block">
      <Skeleton className="my-2 h-4 w-24" />
      <Skeleton className="h-9 w-full" />
    </div>
    <div className="min-w-0 flex-1">
      <div aria-hidden="true" className="flex h-[71px] items-center gap-3 border-b bg-background px-4 lg:px-8">
        <Skeleton className="hidden size-8 rounded-full md:block" />
        <Skeleton className="hidden h-9 w-64 rounded-full md:block" />
        <Skeleton className="ml-auto h-9 w-28 rounded-full" />
      </div>
      <div className="p-4 md:p-8">{children ?? <RecordsTableSkeleton />}</div>
    </div>
  </div>
}