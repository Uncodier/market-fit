import { RoutePending } from '@/app/workspace-preview/preview-handoff'
import { WorkspaceScreenFrame } from "@/app/workspace-preview/WorkspaceScreenFrame"

export default function LeadsLoading() {
  return <RoutePending screen="leads"><WorkspaceScreenFrame screen="leads" /></RoutePending>
}
