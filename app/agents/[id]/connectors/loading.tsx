import { AgentConnectorsShape } from "@/app/agents/AgentConnectorsShape"
import { AgentConnectorsSkeleton } from "@/app/agents/agent-detail-skeletons"

export default function Loading() {
  return <AgentConnectorsShape><AgentConnectorsSkeleton /></AgentConnectorsShape>
}
