import { RoutePending } from '@/app/workspace-preview/preview-handoff'
import { AgentDirectorySkeleton } from "@/app/components/agents/skeleton-components"

export default function Loading() {
  return <RoutePending screen="agentsConfiguration"><AgentDirectorySkeleton /></RoutePending>
}
