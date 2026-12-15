import { useCallback } from 'react'
import useSWR from 'swr'
import { createClient } from '@/lib/supabase/client'
import { getUserData } from '@/app/services/user-service'
import { conversationChannel, isInternalAgentConversation } from '@/lib/chat/conversation-routing'
import { resolveParticipantIdentity } from '@/lib/chat/participant-identity'

export function useLeadData(conversationId: string, siteId?: string) {
  const { data, error, isLoading: isSwrLoadingLead, isValidating, mutate } = useSWR(
    conversationId && !conversationId.startsWith("new-") && siteId ? ['lead-data', conversationId, siteId] : null,
    async ([, convId, sId]) => {
      const supabase = createClient()
      
      const { data: conversationWithLead, error: conversationError } = await supabase
        .from("conversations")
        .select(`
          agent_id,
          lead_id,
          visitor_id,
          channel,
          custom_data,
          leads (
            id,
            name,
            email,
            phone,
            origin,
            do_not_call,
            voice_call_consent_status,
            voice_call_consent_at,
            social_networks,
            assignee_id,
            site_id,
            company_id,
            status,
            companies (
              id,
              name
            )
          )
        `)
        .eq("id", convId)
        .eq("site_id", sId)
        .maybeSingle()
        
      if (conversationError) throw conversationError
      
      if (!conversationWithLead) throw new Error('Conversation not found')
      const routing = {
        conversationAgentId: conversationWithLead.agent_id,
        channel: conversationChannel(conversationWithLead),
        conversationCustomData: conversationWithLead.custom_data,
        isAgentOnly: isInternalAgentConversation(conversationWithLead),
        participantIdentity: resolveParticipantIdentity(conversationWithLead, conversationWithLead.leads),
        visitorId: conversationWithLead.visitor_id,
      }
      
      // Check if this is an agent-only conversation
      if (routing.isAgentOnly) {
        return { leadData: null, isInvalidated: false, ...routing }
      }
      
      const lead = conversationWithLead.leads
      
      if (!lead && conversationWithLead.lead_id) {
        return { leadData: null, isInvalidated: true, ...routing }
      }
      
      if (!lead) return { leadData: null, isInvalidated: false, ...routing }
      
      let assigneeData = null
      if (lead.assignee_id) {
        try {
          assigneeData = await getUserData(lead.assignee_id)
        } catch (error) {
          console.error("Error fetching assignee data:", error)
        }
      }
      
      let companyData = null
      if (lead.companies) {
        if (Array.isArray(lead.companies) && lead.companies.length > 0) {
          companyData = {
            id: lead.companies[0].id,
            name: lead.companies[0].name
          }
        } else if (typeof lead.companies === 'object' && lead.companies.id) {
          companyData = {
            id: lead.companies.id,
            name: lead.companies.name
          }
        }
      }
      
      return {
        leadData: {
          id: lead.id,
          name: routing.participantIdentity.name,
          mergeName: lead.name,
          type: "Lead",
          status: lead.status || "new",
          avatarUrl: routing.participantIdentity.avatarUrl || null,
          email: lead.email,
          phone: lead.phone,
          origin: lead.origin,
          do_not_call: lead.do_not_call,
          voice_call_consent_status: lead.voice_call_consent_status,
          voice_call_consent_at: lead.voice_call_consent_at,
          social_networks: lead.social_networks,
          assignee_id: lead.assignee_id,
          assignee: assigneeData ? {
            id: lead.assignee_id,
            name: assigneeData.name,
            avatar_url: assigneeData.avatar_url
          } : null,
          company: companyData,
          site_id: lead.site_id
        },
        isInvalidated: false,
        ...routing,
      }
    },
    { keepPreviousData: false },
  )

  const isConversationReady = Boolean(data && !error)
  // Optional recipient metadata must not make the conversation itself unavailable.
  const { data: visitorPhone, isLoading: isLoadingVisitorPhone } = useSWR(
    isConversationReady && data?.visitorId && !data.isAgentOnly && data.channel !== 'internal_review' && siteId
      ? ['chat-visitor-phone', conversationId, siteId, data.visitorId] as const
      : null,
    async ([, convId, sId, visitorId]) => {
      const { data: conversation, error: visitorError } = await createClient()
        .from('conversations')
        .select('visitor:visitors!fk_visitor(custom_data)')
        .eq('id', convId)
        .eq('site_id', sId)
        .eq('visitor_id', visitorId)
        .maybeSingle()
      if (visitorError) throw visitorError
      return conversation?.visitor?.custom_data?.whatsapp_phone ?? null
    },
    { keepPreviousData: false, shouldRetryOnError: false },
  )
  
  const refreshLeadData = useCallback((committedChannel?: string) => typeof committedChannel === 'string'
    ? mutate(current => current && { ...current, channel: committedChannel }, { revalidate: true })
    : mutate(), [mutate])

  const isLoadingLead = isSwrLoadingLead && data === undefined

  return {
    leadData: data?.leadData || null,
    participantIdentity: data?.isAgentOnly ? undefined : data?.participantIdentity,
    isLoadingLead,
    isAgentOnlyConversation: data?.isAgentOnly === true,
    conversationAgentId: isConversationReady && !isValidating ? data?.conversationAgentId : undefined,
    conversationChannel: data?.channel,
    conversationCustomData: data?.conversationCustomData,
    visitorPhone: isConversationReady ? visitorPhone : undefined,
    isLoadingVisitorPhone,
    isConversationReady,
    conversationLoadFailed: Boolean(error),
    isValidatingConversation: isValidating,
    isLead: data?.leadData !== null && data?.leadData !== undefined,
    isLeadInvalidated: data?.isInvalidated || false,
    refreshLeadData
  }
}
