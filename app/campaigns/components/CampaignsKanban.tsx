"use client"

import React from "react"
import { Card } from "@/app/components/ui/card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { KanbanColumn } from "@/app/components/campaigns/kanban-column"
import { GroupingSelector } from "@/app/components/ui/grouping-selector"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useCollectionGrouping } from "@/app/hooks/use-collection-grouping"
import { getGroupMoveTarget, groupCollection, type GroupingField, type GroupMove } from "@/lib/collections/grouping"
import { GroupedCardDrag } from '@/app/components/ui/grouped-card-drag'
import type { Campaign } from "@/app/types"

type RequirementRow = {
  id: string
  title: string
  description?: string | null
  status?: string
  priority?: string
  completion_status?: string
  campaign_requirements?: Array<{ campaign_id: string }>
}

function mapCampaignToKanbanTask(campaign: Campaign, requirements: RequirementRow[]) {
  const campaignRequirements = requirements
    .filter((req) => (req.campaign_requirements || []).some((row) => row.campaign_id === campaign.id))
    .map((req) => ({
      id: req.id,
      title: req.title,
      description: req.description || "",
      status: req.status || "backlog",
      priority: (req.priority || "medium") as "high" | "medium" | "low",
      completion_status: req.completion_status || "pending",
    }))

  const spent =
    campaign.budget?.allocated && campaign.budget?.remaining != null
      ? campaign.budget.allocated - campaign.budget.remaining
      : 0

  return {
    id: campaign.id,
    updatedAt: campaign.updatedAt,
    type: campaign.type,
    title: campaign.title,
    description: campaign.description,
    priority: campaign.priority,
    status: campaign.status || "active",
    dueDate: campaign.dueDate
      ? new Date(campaign.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })
      : undefined,
    assignees: campaign.assignees,
    issues: campaign.issues,
    revenue: campaign.revenue,
    budget: campaign.budget,
    costs: {
      fixed: 0,
      variable: 0,
      total: spent,
      currency: campaign.budget?.currency || "USD",
    },
    requirements: campaignRequirements,
    metadata: campaign.metadata,
  }
}

export function CampaignsKanban({
  campaigns,
  requirements,
  siteId,
  searchQuery,
  onGroupMove,
}: {
  campaigns: Campaign[]
  requirements: RequirementRow[]
  siteId?: string
  searchQuery: string
  onGroupMove?: (id: string, field: 'type' | 'status' | 'priority', target: string, revision: string) => Promise<void>
}) {
  const { t } = useLocalization()
  const tasks = React.useMemo(() => campaigns.map(campaign => mapCampaignToKanbanTask(campaign, requirements)), [campaigns, requirements])
  const { nativeColumns, visible } = React.useMemo(() => {
    const nativeColumns = new Map<string, typeof tasks>()
    const visible: typeof tasks = []
    const query = searchQuery.toLowerCase()
    for (const task of tasks) {
      if (!nativeColumns.has(task.type)) nativeColumns.set(task.type, [])
      if (query && !task.title.toLowerCase().includes(query) && !task.description.toLowerCase().includes(query)
        && !task.requirements.some(req => req.title.toLowerCase().includes(query))) continue
      nativeColumns.get(task.type)!.push(task)
      visible.push(task)
    }
    return { nativeColumns, visible }
  }, [tasks, searchQuery])
  const fields = React.useMemo<GroupingField<typeof tasks[number]>[]>(() => [
    { value: "priority", label: t("campaigns.table.priority"), getValue: task => t(`campaigns.priority.${task.priority}`) },
    { value: "status", label: t("campaigns.table.status"), getValue: task => t(`campaigns.status.${task.status}`) },
  ], [t])
  const { field, value, suggestions, onChange } = useCollectionGrouping(visible, fields, "type")
  const groups = React.useMemo(() => field ? groupCollection(visible, field, t("collectionGrouping.missing"))
    : Array.from(nativeColumns, ([type, rows]) => ({ key: type, rows,
        label: type === "publicRelations" ? "Public Relations" : type.charAt(0).toUpperCase() + type.slice(1),
      })), [field, visible, nativeColumns, t])

  const active = value === 'priority' || value === 'status' ? value : 'type'
  const move: GroupMove<typeof tasks[number]> | undefined = onGroupMove && {
    getTarget: row => row[active],
    save: async (row, target) => {
      if (target === null) throw new Error('Campaign field is required')
      await onGroupMove(row.id, active, target, row.updatedAt)
    },
  }
  const board = (saving: boolean) => <div className="flex w-max min-w-full items-start gap-6 px-4 md:px-8 pb-8">
    {groups.map(group => <KanbanColumn key={`${value}:${group.key}`} title={group.label} tasks={group.rows} siteId={siteId}
      drop={move && { id: group.key, disabled: saving || groups.length < 2, blocked: saving || getGroupMoveTarget(group, move) === undefined }} />)}
  </div>

  return (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      {suggestions.length > 0 && <div className="mb-2 flex justify-end px-4 md:px-8">
        <GroupingSelector {...{ value, suggestions, onChange }} defaults={[{ value: "type", label: t("campaigns.create.typeLabel") }]} />
      </div>}
      {move ? <GroupedCardDrag key={value} groups={groups} move={move} getKey={row => row.id}>{board}</GroupedCardDrag> : board(false)}
    </div>
  )
}

export function CampaignsKanbanSkeleton() {
  return (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <div className="flex w-max min-w-full items-start gap-6 px-4 md:px-8 pb-8">
        {[1, 2, 3, 4, 5].map((columnIndex) => (
          <div key={columnIndex} className="flex flex-col w-[320px] max-w-full min-w-0">
              <div className="bg-background rounded-t-md p-3 border-b border-x border-t">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-5 w-6 rounded-full" />
                </div>
              </div>
              <div className="bg-muted/30 rounded-b-md border-b border-x p-2 space-y-3 min-h-[150px]">
                {[1, 2, 3].map((cardIndex) => (
                  <Card key={cardIndex} className="mb-3 p-3 space-y-3">
                    <Skeleton className="h-4 w-[60%]" />
                    <Skeleton className="h-3 w-[90%]" />
                    <Skeleton className="h-8 w-full rounded-md" />
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
  )
}
