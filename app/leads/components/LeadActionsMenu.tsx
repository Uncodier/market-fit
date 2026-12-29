"use client"

import { useRef, useState } from "react"
import { useBusinessCopy } from "@/app/people/business-copy"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { CreateContractLink } from "@/app/contracts/create-link"
import type { LeadMessageRecipient } from "./NewLeadMessage"
import type { AttributionLead } from "../attribution-url"
import { useLeadContactMenu } from "./use-lead-contact-menu"
import { LeadPaymentDialog } from "./LeadPaymentDialog"
import { LeadAutomationSnoozeDialog } from "./LeadAutomationSnoozeDialog"
import { Button } from "@/app/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu"
import {
  Building,
  CreditCard,
  Loader,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  X,
} from "@/app/components/ui/icons"

export type LeadDetailActionKind = "research" | "followup" | "invalidation" | "newConversation"

function BusinessMenuItem({ onSelect }: { onSelect: () => void }) {
  const copy = useBusinessCopy()
  return (
    <DropdownMenuItem onSelect={onSelect}>
      <Building className="mr-2 h-4 w-4" />
      {copy.details}
    </DropdownMenuItem>
  )
}

export function LeadActionsMenu({
  lead,
  loading,
  onResearch,
  onFollowUp,
  onInvalidate,
  onEdit,
  onShowBusiness,
  onConversation,
  onDelete,
}: {
  lead: LeadMessageRecipient & AttributionLead
  loading: LeadDetailActionKind | null
  onResearch: () => void
  onFollowUp: () => void
  onInvalidate: () => void
  onEdit: () => void
  onShowBusiness?: () => void
  onConversation: () => void
  onDelete?: () => void
}) {
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const permissions = useOptionalPermissions()
  const contactMenu = useLeadContactMenu(lead)
  const focusCompanyOnClose = useRef(false)
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button id={contactMenu.triggerId} variant="ghost" size="sm" className="h-8 w-8 p-0" title="Options">
          <span className="sr-only">Open menu</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={event => {
        if (!focusCompanyOnClose.current) return contactMenu.onMenuCloseAutoFocus(event)
        focusCompanyOnClose.current = false
        event.preventDefault()
        onShowBusiness?.()
      }}>
        {contactMenu.items}
        {onShowBusiness && <BusinessMenuItem onSelect={() => { focusCompanyOnClose.current = true }} />}
        <DropdownMenuItem onClick={onResearch} disabled={loading === "research"}>
          {loading === "research" ? <Loader className="mr-2 h-4 w-4" /> : <Search className="mr-2 h-4 w-4" />}
          Lead Research
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onFollowUp} disabled={loading === "followup"}>
          {loading === "followup" ? <Loader className="mr-2 h-4 w-4" /> : <Mail className="mr-2 h-4 w-4" />}
          Lead Follow Up
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onInvalidate} disabled={loading === "invalidation"}>
          {loading === "invalidation" ? <Loader className="mr-2 h-4 w-4" /> : <X className="mr-2 h-4 w-4" />}
          Lead Invalidation
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onEdit}>
          <Pencil className="mr-2 h-4 w-4" />
          Edit fields
        </DropdownMenuItem>
        <CreateContractLink asMenuItem siteId={lead.site_id} origin="lead" id={lead.id} />
        <DropdownMenuItem onClick={() => { if (permissions?.can("update") ?? true) setPaymentOpen(true) }} disabled={!(permissions?.can("update") ?? true)}>
          <CreditCard className="mr-2 h-4 w-4" />
          Settle balance / Add payment
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setSnoozeOpen(true)}>
          <MessageSquare className="mr-2 h-4 w-4" />
          Automation Snooze
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onConversation} disabled={loading === "newConversation"}>
          {loading === "newConversation" ? (
            <Loader className="mr-2 h-4 w-4" />
          ) : (
            <MessageSquare className="mr-2 h-4 w-4" />
          )}
          New Conversation
        </DropdownMenuItem>
        {onDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onDelete} className="text-red-600">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete Lead
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    {contactMenu.dialog}
    <LeadPaymentDialog leadId={lead.id} leadName={lead.name} open={paymentOpen} onOpenChange={setPaymentOpen} />
    <LeadAutomationSnoozeDialog leadId={lead.id} leadName={lead.name} open={snoozeOpen} onOpenChange={setSnoozeOpen} />
    </>
  )
}
