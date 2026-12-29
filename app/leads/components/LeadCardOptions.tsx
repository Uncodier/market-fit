"use client"

import { Button } from "@/app/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { MoreHorizontal } from "@/app/components/ui/icons"
import type { Lead } from "../types"
import { useLeadContactMenu } from "./use-lead-contact-menu"

export function LeadCardOptions({ lead }: { lead: Lead }) {
  const contactMenu = useLeadContactMenu(lead)
  if (!contactMenu.available) return null

  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id={contactMenu.triggerId} variant="ghost" size="icon" className="ml-1 h-8 w-8 shrink-0" aria-label={`Options for ${lead.name}`} title="Options"
          onClick={event => event.stopPropagation()}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={contactMenu.onMenuCloseAutoFocus}>
        {contactMenu.items}
      </DropdownMenuContent>
    </DropdownMenu>
    {contactMenu.dialog}
  </>
}