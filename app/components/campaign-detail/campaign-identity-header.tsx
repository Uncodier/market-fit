"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { copyToClipboard } from "@/app/utils/clipboard"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { toast } from "sonner"
import { EntityAvatar } from "@/app/components/documents/document-list"
import { ClipboardList, Copy, ExternalLink, User } from "@/app/components/ui/icons"
import { useSite } from "@/app/context/SiteContext"
import { Campaign } from "@/app/types"
import { CampaignRequirementDialog, CampaignRequirementFormValues } from "@/app/components/create-requirement-dialog-for-campaign"
import { AddCampaignLeadDialog } from "@/app/components/add-campaign-lead-dialog"
import { campaignPriorityLabel, campaignTypeLabel, formatCampaignBudget } from "./campaign-format"
import { useInlineIdentityEdit, type IdentitySaveResult } from "@/app/hooks/use-inline-identity-edit"

export function CampaignIdentityHeader({
  campaign,
  siteSegments,
  onUpdate,
  onCreateRequirement,
  onReloadLeads,
}: {
  campaign: Campaign
  siteSegments: Array<{ id: string; name: string }>
  onUpdate: (data: Record<string, unknown>) => Promise<IdentitySaveResult>
  onCreateRequirement: (values: CampaignRequirementFormValues) => Promise<{ data?: unknown; error?: string }>
  onReloadLeads: () => void
}) {
  const router = useRouter()
  const { currentSite } = useSite()
  const [manualCopy, setManualCopy] = useState<{ id: string; siteUrl: string; href: string } | null>(null)

  async function copyAttributionUrl() {
    if (!currentSite || currentSite.id !== campaign.siteId) {
      toast.error("Open this campaign in its own site to copy the attribution URL.")
      return
    }
    let url: URL
    try {
      url = new URL(currentSite.url ?? "")
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("Invalid site URL")
      }
    } catch {
      toast.error("Set a valid website URL in site settings first.")
      return
    }
    url.searchParams.set("utm_campaign", campaign.id)
    if (await copyToClipboard(url.href)) {
      setManualCopy(null)
      toast.success("Attribution URL copied")
    } else {
      setManualCopy({ id: campaign.id, siteUrl: currentSite.url ?? "", href: url.href })
    }
  }

  const { editing, inputProps, buttonRef, startEditing, error, errorId } = useInlineIdentityEdit({
    value: campaign.title,
    onSave: (title) => onUpdate({ title }),
    errorMessage: "Failed to update title. Press Enter to retry or Escape to cancel.",
    onError: () => toast.error("Failed to update title"),
  })

  const budgetLabel = formatCampaignBudget(campaign.budget?.allocated, campaign.budget?.currency) || "No budget"
  const subtitle = [campaignTypeLabel(campaign.type), budgetLabel].join(" · ")
  const dueLabel = campaign.dueDate
    ? `Due ${new Date(campaign.dueDate).toLocaleDateString()}`
    : "No due date"
  const priorityLabel = `Priority ${campaignPriorityLabel(campaign.priority)}`
  const outsourced = Boolean(campaign.metadata?.payment_status?.outsourced)
  const canSendToAgents = Boolean(campaign.budget?.allocated && campaign.budget.allocated > 0) && !outsourced

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <EntityAvatar name={campaign.title} className="h-11 w-11 text-sm" />
          <div className="min-w-0">
            {editing ? (
              <Input
                autoFocus
                aria-label="Campaign title"
                {...inputProps}
                className="h-8 text-xl font-semibold max-w-sm"
              />
            ) : (
              <h1 className="text-xl font-semibold leading-tight" aria-label={campaign.title}>
                <Button
                  type="button"
                  variant="ghost"
                  ref={buttonRef}
                  aria-label="Edit campaign title"
                  onClick={startEditing}
                  title={campaign.title}
                  className="block max-w-full text-xl font-semibold leading-tight text-left truncate cursor-text rounded-md border-0 bg-transparent px-1 py-0 -mx-1 hover:bg-muted/50 hover:text-inherit active:scale-100"
                >
                  {campaign.title}
                </Button>
              </h1>
            )}
            {error && (
              <p id={errorId} role="alert" className="text-xs text-destructive mt-1">
                {error}
              </p>
            )}
            <p className="text-sm text-muted-foreground truncate mt-0.5">{subtitle}</p>
            <p className="text-xs text-muted-foreground/80 truncate mt-1">
              {dueLabel} · {priorityLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap lg:justify-end">
          <Button type="button" variant="ghost" size="sm" className="h-8" onClick={copyAttributionUrl}>
            <Copy className="h-3.5 w-3.5 mr-1.5" />
            Copy attribution URL
          </Button>
          <AddCampaignLeadDialog
            campaignId={campaign.id}
            segments={siteSegments}
            onLeadCreated={onReloadLeads}
            trigger={
              <Button variant="ghost" size="sm" className="h-8">
                <User className="h-3.5 w-3.5 mr-1.5" />
                Add Lead
              </Button>
            }
          />
          <CampaignRequirementDialog
            campaignId={campaign.id}
            onCreateRequirement={onCreateRequirement}
            trigger={
              <Button variant="ghost" size="sm" className="h-8">
                <ClipboardList className="h-3.5 w-3.5 mr-1.5" />
                Add Requirement
              </Button>
            }
          />
          {canSendToAgents && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => router.push(`/outsource/checkout?campaignId=${campaign.id}`)}
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              Send to Agents
            </Button>
          )}
          {outsourced && (
            <span className="text-xs text-muted-foreground px-2">
              Outsourced
              {campaign.metadata?.payment_status?.outsource_provider
                ? ` · ${campaign.metadata.payment_status.outsource_provider}`
                : ""}
            </span>
          )}
        </div>
      </div>
      {manualCopy && manualCopy.id === campaign.id && currentSite?.id === campaign.siteId && manualCopy.siteUrl === currentSite?.url && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">
            Automatic copy was blocked. Press Ctrl+C or ⌘C, or touch and hold the link to copy it.
          </p>
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              readOnly
              aria-label="Attribution URL"
              value={manualCopy.href}
              onFocus={event => event.currentTarget.select()}
              onClick={event => event.currentTarget.select()}
            />
            <Button type="button" variant="ghost" size="sm" onClick={() => setManualCopy(null)}>Close</Button>
          </div>
        </div>
      )}
    </div>
  )
}
