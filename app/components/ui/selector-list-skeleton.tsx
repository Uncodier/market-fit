import { Skeleton } from '@/app/components/ui/skeleton'

const labels = { connector: 'Loading connectors', skill: 'Loading skills', context: 'Searching context', member: 'Loading members', copy: 'Loading saved copy' }

export function SelectorListSkeleton({ kind, label = labels[kind] }: { kind: keyof typeof labels; label?: string }) {
  const detailed = kind === 'connector' || kind === 'context' || kind === 'copy'
  return <div role="status" aria-label={label} className="py-1">
    <div aria-hidden="true" className="space-y-1 [&_.animate-pulse]:motion-reduce:animate-none">
      {kind === 'connector' && <Skeleton className="mb-2 h-7 w-full" />}
      {kind === 'context' && <Skeleton className="mx-2 my-2 h-3 w-20" />}
      {(kind === 'member' || kind === 'context' ? ['w-28', 'w-20'] : ['w-28', 'w-20', 'w-32']).map(width =>
        <div key={width} className="flex items-center gap-2 px-2 py-1.5">
          {kind === 'connector' && <Skeleton className="size-3 shrink-0 rounded-full" />}
          {kind !== 'member' && kind !== 'copy' && <Skeleton className="size-4 shrink-0 rounded-sm" />}
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className={`h-3 max-w-full ${width}`} />
            {detailed && <Skeleton className="h-2 w-3/5" />}
          </div>
        </div>)}
    </div>
  </div>
}