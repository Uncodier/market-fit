"use client"

import React, { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { toast } from "sonner"
import { getLeadById, updateLead, deleteLead } from "@/app/leads/actions"
import { getSegments } from "@/app/segments/actions"
import { getCampaigns } from "@/app/campaigns/actions/campaigns/read"
import { getCompanyById } from "@/app/companies/actions"
import { Lead, Segment, AttributionData } from "@/app/leads/types"
import { Campaign } from "@/app/types"
import { LeadDetail } from "@/app/leads/components/LeadDetail"
import { hasBusinessReference } from "@/app/leads/components/BusinessReference"
import { LeadIdentityHeader } from "@/app/leads/components/LeadIdentityHeader"
import { LeadAttributionOptions } from "@/app/leads/components/LeadAttributionOptions"
import { JourneyView } from "@/app/leads/components/JourneyView"
import { ConversationsView } from "@/app/leads/components/ConversationsView"
import { SalesView } from "@/app/leads/components/SalesView"
import { CommerceView } from "@/app/leads/components/CommerceView"
import { DigitalBehaviorView } from "@/app/leads/components/DigitalBehaviorView"
import { DealsView } from "@/app/leads/components/DealsView"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Tabs, TabsContent } from "@/app/components/ui/tabs"
import { ResponsiveTabsList, type TabItem } from "@/app/components/ui/responsive-tabs-list"
import { LeadDetailSkeleton } from "@/app/leads/components/LeadDetailSkeleton"
import { StatusSegmentBar } from "@/app/leads/components/StatusSegmentBar"
import { AttributionModal } from "@/app/leads/components/AttributionModal"
import { getDemoSiteId, isDemoSiteId } from "@/lib/demo-utils"
import { DemoClientDetail } from "@/app/leads/components/DemoClientDetail"

export default function LeadDetailPage(props: { params: Promise<{ id: string }> }) {
  const unwrappedParams = React.use(props.params);
  const { currentSite } = useSite()
  const siteId = getDemoSiteId() || currentSite?.id
  if (siteId && isDemoSiteId(siteId)) {
    return <DemoClientDetail key={`${siteId}:${unwrappedParams.id}`} siteId={siteId} id={unwrappedParams.id} />
  }
  return <LiveLeadDetailPage key={siteId} params={unwrappedParams} />
}

function LiveLeadDetailPage({ params: unwrappedParams }: { params: { id: string } }) {
  const router = useRouter()
  const { currentSite } = useSite()
  const [lead, setLead] = useState<Lead | null>(null)
  const [segments, setSegments] = useState<Segment[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [loading, setLoading] = useState(true)
  const [showAttributionModal, setShowAttributionModal] = useState(false)
  const [pendingStatus, setPendingStatus] = useState<"new" | "contacted" | "qualified" | "cold" | "converted" | "lost" | "not_qualified" | null>(null)
  const [revealEmptyCount, setRevealEmptyCount] = useState(0)
  const [activeTab, setActiveTab] = useState("journey")
  const companyTabRef = React.useRef<HTMLButtonElement>(null)

  const showBusiness = () => {
    // Radix activates the tab on focus, including when navigating from the menu.
    companyTabRef.current?.focus({ preventScroll: true })
    companyTabRef.current?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" })
  }
  
  const leadTabs: TabItem[] = [
    { value: "journey", label: "Customer Journey" },
    { value: "conversations", label: "Conversations" },
    { value: "deals", label: "Deals" },
    { value: "sales", label: "Sales" },
    { value: "commerce", label: "Commerce" },
    { value: "digital-behavior", label: "Digital Behavior" },
  ]
  
  // Extract id safely from params
  const leadId = Array.isArray(unwrappedParams.id) ? unwrappedParams.id[0] : unwrappedParams.id
  
  useEffect(() => {
    if (currentSite?.id && leadId) {
      // Reset title to default when component mounts and while loading
      document.title = 'Leads | Market Fit'
      const resetEvent = new CustomEvent('breadcrumb:update', {
        detail: {
          title: 'Lead Details',
          path: `/leads/${leadId}`,
          section: 'leads'
        }
      })
      window.dispatchEvent(resetEvent)
      
      loadLead()
      loadSegments()
      loadCampaigns()
    }
  }, [currentSite?.id, leadId])
  
  // Add effect to update the title in the topbar when lead is loaded
  useEffect(() => {
    if (lead) {
      // Update the page title for the browser tab
      document.title = `${lead.name} | Leads`
      
      // Emit a custom event to update the breadcrumb with lead name
      const event = new CustomEvent('breadcrumb:update', {
        detail: {
          title: lead.name,
          path: `/leads/${lead.id}`,
          section: 'leads'
        }
      })
      
      // Ensure event is dispatched after DOM is updated
      setTimeout(() => {
        window.dispatchEvent(event)
        console.log('Breadcrumb update event dispatched:', lead.name)
      }, 0)
    }
    
    // Cleanup when component unmounts
    return () => {
      document.title = 'Leads | Market Fit'
    }
  }, [lead])
  
  // Add effect for component mount/unmount to ensure clean state
  useEffect(() => {
    // When component mounts, set default title
    document.title = 'Leads | Market Fit'
    
    // Cleanup when component unmounts
    return () => {
      document.title = 'Leads | Market Fit'
      const resetEvent = new CustomEvent('breadcrumb:update', {
        detail: {
          title: null,
          path: null,
          section: 'leads'
        }
      })
      window.dispatchEvent(resetEvent)
    }
  }, [])
  
  const loadLead = async () => {
    if (!currentSite?.id || !leadId) return
    
    setLoading(true)
    try {
      const result = await getLeadById(leadId as string, currentSite.id)
      
      if (result.error || !result.lead) {
        toast.error(result.error || "Lead not found")
        router.push("/leads")
        return
      }
      
      setLead(result.lead)
    } catch (error) {
      console.error("Error loading lead:", error)
      toast.error("Error loading lead")
      router.push("/leads")
    } finally {
      setLoading(false)
    }
  }
  
  const loadSegments = async () => {
    if (!currentSite?.id) return
    
    try {
      const result = await getSegments(currentSite.id)
      
      if (result.error) {
        console.error(result.error)
        return
      }
      
      setSegments(result.segments || [])
    } catch (error) {
      console.error("Error loading segments:", error)
    }
  }
  
  const loadCampaigns = async () => {
    if (!currentSite?.id) return
    
    try {
      const result = await getCampaigns(currentSite.id)
      
      if (result.error) {
        console.error(result.error)
        return
      }
      
      setCampaigns(result.data || [])
    } catch (error) {
      console.error("Error loading campaigns:", error)
    }
  }
  
  const handleUpdateLead = async (id: string, data: Partial<Lead>) => {
    const updatingCompanyLink = Object.prototype.hasOwnProperty.call(data, "company_id")
    const updatingRelation = updatingCompanyLink || Object.prototype.hasOwnProperty.call(data, "default_price_list_id")
    if (!currentSite?.id || !lead) {
      toast.error("No site selected or lead not found")
      if (updatingRelation) throw new Error("No site selected or lead not found")
      return
    }
    
    try {
      // Build updateData - only include changed fields + id + site_id
      const updateData = {
        ...Object.fromEntries(Object.entries(data).filter(([key, value]) => key !== "id" && value !== undefined)),
        id,
        site_id: currentSite.id,
      }
      
      const result = await updateLead(updateData)
      
      if (result.error) {
        if (updatingRelation) throw new Error(result.error)
        toast.error(result.error)
        return
      }
      
      // Refresh relation metadata as well as the ID so the header cannot keep
      // displaying the previously linked company after a successful save.
      let companyData: Partial<Lead> = {}
      if (updatingCompanyLink) {
        let company: Lead["company"] = null
        if (data.company_id) {
          try {
            const result = await getCompanyById(data.company_id)
            company = result.company
          } catch (error) {
            console.error("Error refreshing company:", error)
          }
        }
        companyData = { company, companies: company?.name ? { name: company.name } : null }
      }
      setLead((prev: Lead | null) => prev ? { ...prev, ...data, ...companyData } : null)
      
      toast.success("Lead updated successfully")
    } catch (error) {
      console.error("Error updating lead:", error)
      toast.error("Error updating lead")
      // Field editors need a rejected save to retain their draft on failure.
      if (updatingRelation) throw error
    }
  }
  
  const handleDeleteLead = async (id: string) => {
    try {
      const result = await deleteLead(id)
      
      if (result.error) {
        toast.error(result.error)
        return
      }
      
      toast.success("Lead deleted successfully")
      router.push("/leads")
    } catch (error) {
      console.error("Error deleting lead:", error)
      toast.error("Error deleting lead")
    }
  }
  
  // Handler for status change
  const handleStatusChange = (status: "new" | "contacted" | "qualified" | "cold" | "converted" | "lost" | "not_qualified") => {
    if (status === "converted" || status === "lost") {
      // Show attribution modal for conversion or loss
      setPendingStatus(status)
      setShowAttributionModal(true)
    } else {
      // Direct update for other statuses
      if (lead) {
        handleUpdateLead(lead.id, { status })
      }
    }
  }

  const handleAttributionConfirm = async (attribution: AttributionData) => {
    if (lead && pendingStatus) {
      try {
        await handleUpdateLead(lead.id, { 
          status: pendingStatus,
          attribution: attribution
        })
        setPendingStatus(null)
      } catch (error) {
        console.error('Error updating lead with attribution:', error)
        toast.error("Error updating lead")
        setPendingStatus(null)
      }
    }
  }

  const handleAttributionCancel = () => {
    setPendingStatus(null)
    setShowAttributionModal(false)
  }
  
  if (loading) {
    return <LeadDetailSkeleton />
  }
  
  return (
    <div className="flex-1 p-0">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <StickyHeader>
          <div className="pt-0 flex-1 w-full min-w-0">
            <div className="flex items-center justify-between w-full gap-4">
              <ResponsiveTabsList 
                tabs={leadTabs}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                className="w-auto flex-1 max-w-full"
              />
              {lead && (
                <div className="flex items-center overflow-x-auto shrink-0">
                  <StatusSegmentBar
                    currentStatus={lead.status}
                    onStatusChange={handleStatusChange}
                  />
                </div>
              )}
            </div>
          </div>
        </StickyHeader>

        {lead && (
          <div className="px-4 lg:px-8 py-5">
            <LeadAttributionOptions.Provider value={{ segments, campaigns }}>
              <LeadIdentityHeader
                lead={lead}
                onUpdateLead={handleUpdateLead}
                onDeleteLead={handleDeleteLead}
                onShowBusiness={hasBusinessReference(lead) ? showBusiness : undefined}
                onRevealFields={() => {
                  setRevealEmptyCount(prev => prev + 1)
                  setTimeout(() => {
                    const aside = document.getElementById('lead-details-aside')
                    if (aside) {
                      aside.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      aside.classList.add('ring-2', 'ring-primary/50', 'bg-primary/5', 'rounded-xl', 'transition-all', 'duration-500', 'p-4')
                      setTimeout(() => {
                        aside.classList.remove('ring-2', 'ring-primary/50', 'bg-primary/5')
                        setTimeout(() => {
                          aside.classList.remove('transition-all', 'duration-500', 'rounded-xl', 'p-4')
                        }, 500)
                      }, 1500)
                    }
                  }, 50)
                }}
              />
            </LeadAttributionOptions.Provider>
            <div className="mt-5 flex flex-col lg:flex-row border-t border-border/50">
              <div className="w-full lg:min-w-0 lg:flex-1 pt-5 lg:pr-8">
                <TabsContent value="journey" className="mt-0 pt-0">
                  <JourneyView leadId={lead.id} leadStatus={lead.status} />
                </TabsContent>
                <TabsContent value="conversations" className="mt-0 pt-0">
                  <ConversationsView leadId={lead.id} />
                </TabsContent>
                <TabsContent value="deals" className="mt-0 pt-0">
                  <DealsView leadId={lead.id} />
                </TabsContent>
                <TabsContent value="sales" className="mt-0 pt-0">
                  <SalesView leadId={lead.id} />
                </TabsContent>
                <TabsContent value="commerce" className="mt-0 pt-0">
                  <CommerceView key={`${currentSite?.id}:${lead.id}`} leadId={lead.id} />
                </TabsContent>
                <TabsContent value="digital-behavior" className="mt-0 pt-0">
                  <DigitalBehaviorView leadId={lead.id} />
                </TabsContent>
              </div>

              <aside className="w-full lg:w-[340px] xl:w-[380px] shrink-0 pt-5 lg:pl-8 lg:border-l border-border/50">
                <div id="lead-details-aside" className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
                  <LeadDetail
                    lead={lead}
                    companyTabRef={companyTabRef}
                    segments={segments}
                    campaigns={campaigns}
                    onUpdateLead={handleUpdateLead}
                    onCallConsentSaved={(saved) => setLead((previous) =>
                      previous?.id === saved.id ? { ...previous, ...saved } : previous
                    )}
                    revealEmptyCount={revealEmptyCount}
                  />
                </div>
              </aside>
            </div>
          </div>
        )}
      </Tabs>

      {/* Attribution Modal */}
      {pendingStatus && (pendingStatus === "converted" || pendingStatus === "lost") && (
        <AttributionModal
          isOpen={showAttributionModal}
          onOpenChange={setShowAttributionModal}
          leadName={lead?.name || ""}
          statusType={pendingStatus}
          onConfirm={handleAttributionConfirm}
          onCancel={handleAttributionCancel}
        />
      )}
    </div>
  )
}