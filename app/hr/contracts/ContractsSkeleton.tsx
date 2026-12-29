import { Pending } from '@/app/components/skeletons/collection-loading'
import { ContractRows } from '@/app/components/skeletons/collection-tables'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Card, CardHeader, CardContent } from '@/app/components/ui/card'

export function ContractsSkeleton({ rowsOnly = false }: { rowsOnly?: boolean }) {
  const rows = <ContractRows kind="employment"/>
  return <Pending label="Loading employment contracts">
    {rowsOnly ? rows : <div className="min-h-[calc(100vh-var(--topbar-height,64px))] bg-muted/30">
      <div className="flex h-[var(--workspace-header-height,64px)] items-center justify-between gap-3 border-b bg-background px-4 lg:px-8">
        <Skeleton className="h-8 w-80 rounded-full"/><Skeleton className="size-9 shrink-0 rounded-full md:w-64"/>
      </div>
      <div className="p-4 md:p-6">{rows}</div>
    </div>}
  </Pending>
}

export function ContractDetailSkeleton() {
  return <Pending label="Loading employment contract">
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex justify-between"><Skeleton className="h-9 w-28"/><Skeleton className="h-9 w-20"/></div>
      <Card className="border-border/50 shadow-sm">
        <CardHeader className="border-b bg-muted/10 px-4 pb-4 sm:px-6">
          <Skeleton className="h-7 w-44 max-w-full"/><Skeleton className="h-5 w-32 max-w-full"/>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <Skeleton className="h-5 w-20 rounded-full"/>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 10 }, (_, i) => <div className="space-y-2 py-1" key={i}>
              <Skeleton className="h-3 w-24 max-w-full"/><Skeleton className={i % 2 ? 'h-4 w-1/3' : 'h-4 w-1/2'}/>
            </div>)}
          </div>
        </CardContent>
      </Card>
    </div>
  </Pending>
}
