import { CollectionGroupingBoard } from "@/app/components/ui/collection-grouping-board"
import { Button } from "@/app/components/ui/button"
import { Card, CardFooter } from "@/app/components/ui/card"
import { CheckCircle2, Loader, Mail, Search } from "@/app/components/ui/icons"
import { TooltipProvider } from "@/app/components/ui/tooltip"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { CollectionGroup, GroupingField } from "@/lib/collections/grouping"
import type { Lead } from "../types"
import { LeadAssigneeCell } from "./lead-assignee-cell"
import { LeadCardOptions } from "./LeadCardOptions"
import { useLeadTableActions } from "./use-lead-table-actions"

type BoardProps = {
  groups: CollectionGroup<Lead>[]
  field?: GroupingField<Lead>
  leads: Lead[]
  onLeadClick: (lead: Lead, ordered: Lead[]) => void
  onUpdateLead: (id: string, updates: Partial<Lead>) => void
  userData: Record<string, { name: string }>
  invalidateJourneyStageCache: (id: string) => void
}

export function LeadFieldBoard({ groups, field, leads, onLeadClick, userData, onUpdateLead, invalidateJourneyStageCache }: BoardProps) {
  const { t } = useLocalization()
  const actions = useLeadTableActions({ leads, onUpdateLead, invalidateJourneyStageCache })
  return <TooltipProvider>
    <CollectionGroupingBoard groups={groups} move={field?.move} getKey={lead => lead.id} renderCard={(lead, ordered) => (
      <Card>
        <button type="button" className="block w-full rounded-t-lg p-3 text-left hover:bg-muted/30" onClick={() => onLeadClick(lead, ordered)}>
          <span className="block truncate text-sm font-medium">{lead.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{lead.email || lead.phone}</span>
          <span className="block text-xs text-muted-foreground">{t(`leads.tabs.${lead.status === "not_qualified" ? "notQualified" : lead.status}`)}</span>
        </button>
        <CardFooter className="justify-end gap-1 border-t bg-muted/30 px-2 py-1">
          {([['research', 'Lead Research', Search, actions.handleLeadResearch], ['followup', 'Lead Follow Up', Mail, actions.handleLeadFollowUp]] as const)
            .map(([kind, label, Icon, handle]) => (
              <Button key={kind} type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={label} title={label}
                disabled={actions.loadingActions[lead.id] === kind} onClick={() => handle(lead.id)}>
                {actions.loadingActions[lead.id] === kind ? <Loader className="h-4 w-4" /> : actions.successActions[lead.id] === kind
                  ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </Button>
            ))}
          <LeadAssigneeCell assigneeId={lead.assignee_id} currentUserId={actions.user?.id} assigneeName={lead.assignee_id ? userData[lead.assignee_id]?.name : undefined}
            assigning={actions.assigningLeads[lead.id]} onToggle={() => actions.handleToggleAssignee(lead.id)} />
          <LeadCardOptions lead={lead} />
        </CardFooter>
      </Card>
    )} />
  </TooltipProvider>
}