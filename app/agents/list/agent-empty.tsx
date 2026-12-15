import { EmptyState } from "@/app/components/ui/empty-state"
import { Bot } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"

export function AgentEmpty({ filtered }: { filtered: boolean }) {
  const { t } = useLocalization()
  return <EmptyState variant="fancy" icon={<Bot />} className="flex-1"
    title={t(filtered ? 'agents.grid.empty.title' : 'workspaceEmpty.agents.title')}
    description={t(filtered ? 'workspaceEmpty.agents.filtered' : 'workspaceEmpty.agents.description')} />
}