"use client"

import { useId, useState } from "react"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { useSite } from "@/app/context/SiteContext"
import { DropdownMenuItem } from "@/app/components/ui/dropdown-menu"
import { LinkIcon, Mail } from "@/app/components/ui/icons"
import { isRealSiteId } from "@/lib/demo-utils"
import { NewLeadMessageDialog, type LeadMessageRecipient } from "./NewLeadMessage"
import { LeadAttributionUrlDialog } from "./LeadAttributionUrlDialog"
import type { AttributionLead } from "../attribution-url"

export function useLeadContactMenu(lead: LeadMessageRecipient & AttributionLead, singleLead = true) {
  const { currentSite } = useSite()
  const permissions = useOptionalPermissions()
  const triggerId = useId()
  const [dialog, setDialog] = useState<{ scope: string; kind: "message" | "url" }>()
  const scope = `${currentSite?.id}:${lead.id}`
  const live = singleLead && isRealSiteId(currentSite?.id)
  const canCreate = live && (!permissions || permissions.can("insert"))
  const canGenerate = canCreate && lead.site_id === currentSite?.id
  const active = dialog?.scope === scope ? dialog.kind : undefined
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault()
    document.getElementById(triggerId)?.focus()
  }

  return {
    available: canCreate,
    triggerId,
    onMenuCloseAutoFocus: (event: Event) => { if (active) event.preventDefault() },
    items: <>
      {canCreate && <DropdownMenuItem onClick={event => event.stopPropagation()} onSelect={() => setDialog({ scope, kind: "message" })}>
        <Mail className="mr-2 h-4 w-4" /> New Message
      </DropdownMenuItem>}
      {canGenerate && <DropdownMenuItem onClick={event => event.stopPropagation()} onSelect={() => setDialog({ scope, kind: "url" })}>
        <LinkIcon className="mr-2 h-4 w-4" /> Generate attribution URL
      </DropdownMenuItem>}
    </>,
    dialog: active && currentSite && <div className="contents" onClick={event => event.stopPropagation()}>
      {active === "message" && canCreate && <NewLeadMessageDialog key={scope} site={currentSite} lead={lead} open
        onOpenChange={next => { if (!next) setDialog(undefined) }} onCloseAutoFocus={onCloseAutoFocus} />}
      {active === "url" && canGenerate && <LeadAttributionUrlDialog key={scope} site={currentSite} lead={lead}
        onClose={() => setDialog(undefined)} onCloseAutoFocus={onCloseAutoFocus} />}
    </div>,
  }
}