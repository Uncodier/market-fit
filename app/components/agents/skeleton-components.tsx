import { AgentLoadingRegion } from "./agent-loading-region"
import { Skeleton } from "@/app/components/ui/skeleton"
import { TableCell, TableRow } from "@/app/components/ui/table"
import { AgentBoardShape, AgentDirectoryShape } from "./agent-directory-shape"

export function AgentBoardSkeleton() {
  return <AgentLoadingRegion><AgentBoardShape /></AgentLoadingRegion>
}

export function AgentDirectorySkeleton() {
  return <AgentLoadingRegion className="flex-1">
    <AgentDirectoryShape />
  </AgentLoadingRegion>
}

/** Remains a real table row with the same six columns as GridAgentRow. */
export function GridAgentRowSkeleton() {
  return <TableRow aria-hidden="true" className="motion-reduce:[&_.animate-pulse]:animate-none">
    <TableCell className="space-y-2 py-3.5 pl-4 sm:pl-6"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-3/4" /></TableCell>
    <TableCell><Skeleton className="h-3 w-14" /></TableCell>
    <TableCell><div className="flex items-center gap-2"><Skeleton className="size-2 rounded-full" /><Skeleton className="h-3 w-12" /></div></TableCell>
    <TableCell><div className="flex gap-1"><Skeleton className="size-5 rounded-full" /><Skeleton className="size-5 rounded-full" /></div></TableCell>
    <TableCell><Skeleton className="ml-auto h-3 w-16" /></TableCell>
    <TableCell className="pr-4 sm:pr-6"><div className="flex justify-end gap-1"><Skeleton className="size-7 rounded-full" /><Skeleton className="size-7 rounded-full" /></div></TableCell>
  </TableRow>
}
