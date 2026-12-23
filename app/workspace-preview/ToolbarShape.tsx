import { Skeleton } from '@/app/components/ui/skeleton'

export function ToolbarShape() {
  return <div aria-hidden="true" className="flex min-h-[var(--workspace-header-height,64px)] shrink-0 items-center gap-3 overflow-hidden border-b bg-background px-4 py-3 lg:px-8">
    <Skeleton className="h-8 w-24 rounded-full md:w-64" />
    <Skeleton className="ml-auto hidden h-9 w-40 rounded-full md:block" />
    <Skeleton className="ml-auto size-8 rounded-full md:ml-0" />
    <Skeleton className="h-8 w-16 rounded-full" />
  </div>
}
