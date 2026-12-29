"use client"

import { useState, type Ref } from "react"
import { Lead, Segment } from "@/app/leads/types"
import { Campaign } from "@/app/types"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs"
import { DetailsTab } from "./DetailsTab"
import { CompanyTab } from "./CompanyTab"
import { BusinessReference, hasBusinessReference } from "./BusinessReference"
import { SocialNetworkTab } from "./SocialNetworkTab"
import { AddressTab } from "./AddressTab"
import { NotesTab } from "./NotesTab"
import { hasPropertyValue } from "./PropertyRow"
import type { SavedCallConsent } from "../call-consent-schema"

interface LeadDetailProps {
  lead: Lead
  companyTabRef: Ref<HTMLButtonElement>
  segments: Segment[]
  campaigns: Campaign[]
  onUpdateLead: (id: string, data: Partial<Lead>) => Promise<void>
  onCallConsentSaved: (lead: SavedCallConsent) => void
  revealEmptyCount?: number
}

export function LeadDetail({
  lead,
  companyTabRef,
  segments,
  campaigns,
  onUpdateLead,
  onCallConsentSaved,
  revealEmptyCount = 0,
}: LeadDetailProps) {
  const [emptyToggle, setEmptyToggle] = useState({ count: revealEmptyCount, visible: revealEmptyCount > 0 })
  const showEmpty = emptyToggle.count === revealEmptyCount ? emptyToggle.visible : revealEmptyCount > 0
  const toggleEmpty = () => setEmptyToggle({ count: revealEmptyCount, visible: !showEmpty })

  const createdLabel = new Date(lead.created_at).toLocaleDateString()
  const updatedLabel = lead.updated_at
    ? new Date(lead.updated_at).toLocaleDateString()
    : null

  return (
    <div className="w-full min-w-0">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-3">
        About
      </p>
      <Tabs key={lead.id} defaultValue={hasBusinessReference(lead) ? "company" : "details"} className="w-full min-w-0">
        <TabsList className="h-8 p-0.5 bg-muted/30 rounded-full w-full justify-start overflow-x-auto mb-3">
          <TabsTrigger value="details" className="h-7 px-3 rounded-full text-xs font-medium">
            Info
          </TabsTrigger>
          <TabsTrigger ref={companyTabRef} value="company" className="h-7 px-3 rounded-full text-xs font-medium">
            Company
          </TabsTrigger>
          <TabsTrigger value="social_networks" className="h-7 px-3 rounded-full text-xs font-medium">
            Profiles
          </TabsTrigger>
          <TabsTrigger value="address" className="h-7 px-3 rounded-full text-xs font-medium">
            Address
          </TabsTrigger>
          <TabsTrigger value="notes" className="h-7 px-3 rounded-full text-xs font-medium">
            Notes
            {hasPropertyValue(lead.notes) && (
              <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary inline-block" />
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="mt-0 min-w-0">
          <DetailsTab
            lead={lead}
            segments={segments}
            campaigns={campaigns}
            showEmpty={showEmpty}
            onToggleEmpty={toggleEmpty}
            onUpdateLead={onUpdateLead}
            onCallConsentSaved={onCallConsentSaved}
          />
        </TabsContent>
        <TabsContent value="company" forceMount={hasBusinessReference(lead) ? true : undefined}
          className="mt-0 min-w-0 data-[state=inactive]:hidden">
          {hasBusinessReference(lead) && (
            <BusinessReference key={`${lead.site_id}:${lead.id}:${lead.company.google_place_id}`}
              siteId={lead.site_id} leadId={lead.id} company={lead.company} />
          )}
          <CompanyTab
            lead={lead}
            showEmpty={showEmpty}
            onToggleEmpty={toggleEmpty}
            onUpdateLead={onUpdateLead}
          />
        </TabsContent>
        <TabsContent value="social_networks" className="mt-0 min-w-0">
          <SocialNetworkTab
            lead={lead}
            showEmpty={showEmpty}
            onToggleEmpty={toggleEmpty}
            onUpdateLead={onUpdateLead}
          />
        </TabsContent>
        <TabsContent value="address" className="mt-0 min-w-0">
          <AddressTab
            lead={lead}
            showEmpty={showEmpty}
            onToggleEmpty={toggleEmpty}
            onUpdateLead={onUpdateLead}
          />
        </TabsContent>
        <TabsContent value="notes" className="mt-0 min-w-0">
          <NotesTab lead={lead} onUpdateLead={onUpdateLead} />
        </TabsContent>
      </Tabs>

      <p className="text-[11px] text-muted-foreground mt-6">
        {createdLabel}
        {updatedLabel ? ` · Updated ${updatedLabel}` : ""}
      </p>
    </div>
  )
}
