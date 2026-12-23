import { SectionCard, SectionCardContent, SectionCardHeader, SectionCardFrameFooter } from "@/app/components/ui/section-card-frame"
import { Skeleton } from "@/app/components/ui/skeleton"

/** Shared footprint for the serving agent and per-connection actions. */
export function ChannelAgentRowShape({ profile = false, compact = false }: { profile?: boolean; compact?: boolean }) {
  return <div className="flex min-w-0 flex-auto items-center justify-between gap-2">
    <div className="flex min-w-0 items-center gap-2">
      <Skeleton className="size-4 shrink-0 rounded-full" />
      <div className="min-w-0 space-y-1.5"><Skeleton className="h-3.5 w-20 max-w-full" /><Skeleton className="h-3 w-28 max-w-full" /></div>
    </div>
    {profile && <Skeleton className={compact ? "size-8 rounded-full" : "size-8 rounded-full sm:w-24"} />}
  </div>
}

export function ChannelCardShape({ profile = false }: { profile?: boolean }) {
  return <SectionCard>
    <SectionCardHeader>
      <div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2"><Skeleton className="size-5 shrink-0" /><Skeleton className="h-5 w-28 max-w-full" /></div>
        <div className="flex shrink-0 items-center gap-2"><Skeleton className="h-5 w-12 rounded-full" />
          {!profile && <Skeleton className="size-8 rounded-full" />}</div></div>
      {profile && <Skeleton className="h-4 w-36 max-w-full" />}
    </SectionCardHeader>
    {!profile && <SectionCardContent><div className="flex items-center gap-4 rounded-lg border p-4">
      <Skeleton className="size-12 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-5 w-40 max-w-full" /><Skeleton className="h-4 w-16" /></div>
    </div></SectionCardContent>}
    <SectionCardFrameFooter><ChannelAgentRowShape profile={profile} /></SectionCardFrameFooter>
  </SectionCard>
}
