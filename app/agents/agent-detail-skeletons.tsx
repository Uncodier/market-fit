import { AgentConnectorRows } from "./AgentConnectorsShape"
import { AgentLoadingRegion } from "@/app/components/agents/agent-loading-region"
import { Skeleton } from "@/app/components/ui/skeleton"
import { AgentPageShape } from "./AgentPageShape"

export function ContextFilesSkeleton() {
  return <AgentLoadingRegion><div className="space-y-2">
    {[0, 1, 2].map(i => <div key={i} className="flex min-h-16 items-center gap-3 rounded-lg border p-3">
      <Skeleton className="size-8 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-3 w-24 max-w-full" /></div>
      <Skeleton className="h-8 w-16 shrink-0 rounded-full" />
    </div>)}
  </div></AgentLoadingRegion>
}

export function AgentConnectorsSkeleton() {
  return <AgentLoadingRegion><AgentConnectorRows /></AgentLoadingRegion>
}

export function AgentPageSkeleton({ draft = false }: { draft?: boolean }) {
  return <AgentLoadingRegion className="flex-1"><AgentPageShape draft={draft} /></AgentLoadingRegion>
}
