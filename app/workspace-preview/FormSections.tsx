import { Skeleton } from '@/app/components/ui/skeleton'

export function FormSections({ count }: { count: number }) {
  return <div className="space-y-6">{Array.from({ length: count }, (_, i) => (
    <div key={i} className="space-y-4 overflow-hidden rounded-xl border bg-card p-5">
      <Skeleton className="h-6 w-1/3" /><Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-1/2" />
    </div>
  ))}</div>
}
