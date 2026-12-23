import { AgentLoadingRegion } from "./agent-loading-region"
import { Skeleton } from "@/app/components/ui/skeleton"
import { ChannelCardShape } from "./channel-shapes"
export { ChannelAgentRowShape, ChannelCardShape } from "./channel-shapes"

export function AgentChannelsSkeleton() {
  return <AgentLoadingRegion><div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-7 w-28 max-w-full" /><Skeleton className="h-4 w-64 max-w-full" /></div>
      <Skeleton className="h-9 w-32 rounded-full" />
    </div>
    <div className="space-y-2"><Skeleton className="h-5 w-44 max-w-full" />
      <ChannelCardShape profile /><ChannelCardShape profile /></div>
    <Skeleton className="h-9 w-48 max-w-full rounded-full" />
  </div></AgentLoadingRegion>
}
