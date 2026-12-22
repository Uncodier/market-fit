'use server'

import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import { requirementFormSchema, type RequirementFormValues } from "./schema"
import { COMPLETION_STATUS, type RequirementType, type RequirementStatusType, type CompletionStatusType } from "./types"
import { deleteRequirementRecord } from "./delete-requirement"
import { changeRequirementStatus, type StatusSnapshot } from "./status-transition"
import { requireRowEdit } from "@/lib/permissions/require-row-edit"

export type { RequirementFormValues } from "./schema"

export async function createRequirement(data: RequirementFormValues) {
  const supabase = await createClient()

  const result = requirementFormSchema.safeParse(data)
  if (!result.success) {
    return {
      error: result.error.message
    }
  }

  try {
    // Primero insertamos el requerimiento
    const { data: requirement, error: requirementError } = await supabase
      .from("requirements")
      .insert({
        title: data.title,
        description: data.description,
        type: data.type,
        priority: data.priority,
        status: data.status,
        completion_status: data.completionStatus,
        source: data.source,
        budget: data.budget,
        site_id: data.site_id,
        user_id: data.user_id,
        created_at: data.created_at,
        updated_at: data.updated_at
      })
      .select()
      .single()

    if (requirementError) {
      return {
        error: requirementError.message
      }
    }

    // Luego insertamos las relaciones con los segmentos
    const requirementSegments = data.segments.map(segmentId => ({
      requirement_id: requirement.id,
      segment_id: segmentId
    }))

    const { error: segmentsError } = await supabase
      .from("requirement_segments")
      .insert(requirementSegments)

    if (segmentsError) {
      // Si hay error al insertar los segmentos, eliminamos el requerimiento
      await supabase
        .from("requirements")
        .delete()
        .eq("id", requirement.id)
      
      return {
        error: segmentsError.message
      }
    }

    // Insertamos las relaciones con las campañas (si existen)
    if (data.campaigns && data.campaigns.length > 0) {
      const requirementCampaigns = data.campaigns.map(campaignId => ({
        requirement_id: requirement.id,
        campaign_id: campaignId
      }))

      const { error: campaignsError } = await supabase
        .from("campaign_requirements")
        .insert(requirementCampaigns)

      if (campaignsError) {
        console.error("Error al insertar relaciones de campañas:", campaignsError)
        // No eliminamos el requerimiento si falla la relación con campañas
        // ya que la relación con segmentos ya está creada
      }
    }

    revalidatePath("/requirements")
    
    return { data: requirement }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Error inesperado al crear el requerimiento"
    }
  }
}

export async function updateRequirementStatus(id: string, status: RequirementStatusType, expected: StatusSnapshot, build = false) {
  return changeRequirementStatus(id, status, expected, build)
}

export async function updateCompletionStatus(id: string, completionStatus: CompletionStatusType) {
  const supabase = await createClient()

  // Validar el status de finalización recibido
  if (![COMPLETION_STATUS.PENDING, COMPLETION_STATUS.COMPLETED, COMPLETION_STATUS.REJECTED].includes(completionStatus)) {
    return {
      error: `Estado de finalización no válido: ${completionStatus}`
    }
  }

  const { data: requirement, error } = await supabase
    .from("requirements")
    .update({ completion_status: completionStatus })
    .eq("id", id)
    .select()
    .single()

  if (error) {
    return {
      error: error.message
    }
  }

  revalidatePath("/requirements")
  return { data: requirement }
}

export async function updateRequirementPriority(id: string, priority: "high" | "medium" | "low") {
  const supabase = await createClient()

  // Validar la prioridad recibida
  if (!["high", "medium", "low"].includes(priority)) {
    return {
      error: `Prioridad no válida: ${priority}`
    }
  }

  const { data: requirement, error } = await supabase
    .from("requirements")
    .update({ priority })
    .eq("id", id)
    .select()
    .single()

  if (error) {
    return {
      error: error.message
    }
  }

  revalidatePath("/requirements")
  return { data: requirement }
}

interface UpdateRequirementData {
  id: string
  siteId: string
  updatedAt: string
  title: string
  description: string
  type: RequirementType
  priority: "high" | "medium" | "low"
  source: string
  budget: number | null
  segments: string[]
  campaigns: string[]
  campaign_id: string
  outsourceInstructions: string
  workflow: { workflow_nodes: unknown[]; workflow_connections: unknown[] }
}

export async function updateRequirement(data: UpdateRequirementData) {
  try {
    const supabase = await requireRowEdit(data.siteId, data.id)
    // The editor never owns lifecycle fields or the runner's metadata. Merge
    // only the graph on the locked row, not an old copy from the browser.
    const { data: requirement, error: requirementError } = await supabase.rpc('save_requirement_draft_from_web', {
      p_id: data.id, p_site_id: data.siteId, p_updated_at: data.updatedAt,
      p_fields: {
        title: data.title,
        description: data.description,
        type: data.type,
        priority: data.priority,
        source: data.source,
        budget: data.budget,
        instructions: data.outsourceInstructions,
        workflow_nodes: data.workflow.workflow_nodes,
        workflow_connections: data.workflow.workflow_connections,
      },
    })
    if (requirementError || requirement?.id !== data.id || !requirement.updated_at) {
      return { error: 'Save not confirmed. Refresh the requirement before trying again.' }
    }

    const desiredSegmentIds = [...new Set(data.segments || [])].sort()
    const { data: currentSegments, error: currentSegmentsError } = await supabase
      .from("requirement_segments")
      .select("segment_id")
      .eq("requirement_id", data.id)
    if (currentSegmentsError) {
      return { error: `Failed to read requirement segments: ${currentSegmentsError.message}` }
    }
    const currentSegmentIds = (currentSegments || [])
      .map((relation: { segment_id: string }) => relation.segment_id)
      .sort()

    if (JSON.stringify(currentSegmentIds) !== JSON.stringify(desiredSegmentIds)) {
      const { error: deleteSegmentsError } = await supabase
        .from("requirement_segments")
        .delete()
        .eq("requirement_id", data.id)
      if (deleteSegmentsError) {
        return { error: `Failed to update requirement segments: ${deleteSegmentsError.message}` }
      }
      if (desiredSegmentIds.length > 0) {
        const { error: segmentsError } = await supabase
          .from("requirement_segments")
          .insert(desiredSegmentIds.map((segmentId) => ({
            requirement_id: data.id,
            segment_id: segmentId,
          })))
        if (segmentsError) {
          return { error: `Failed to update requirement segments: ${segmentsError.message}` }
        }
      }
    }

    const desiredCampaignIds = [
      ...new Set(data.campaign_id ? [data.campaign_id] : (data.campaigns || [])),
    ].sort()
    const { data: currentCampaigns, error: currentCampaignsError } = await supabase
      .from("campaign_requirements")
      .select("campaign_id")
      .eq("requirement_id", data.id)
    if (currentCampaignsError) {
      return { error: `Failed to read requirement campaigns: ${currentCampaignsError.message}` }
    }
    const currentCampaignIds = (currentCampaigns || [])
      .map((relation: { campaign_id: string }) => relation.campaign_id)
      .sort()

    if (JSON.stringify(currentCampaignIds) !== JSON.stringify(desiredCampaignIds)) {
      const { error: deleteCampaignsError } = await supabase
        .from("campaign_requirements")
        .delete()
        .eq("requirement_id", data.id)
      if (deleteCampaignsError) {
        return { error: `Failed to update requirement campaigns: ${deleteCampaignsError.message}` }
      }
      if (desiredCampaignIds.length > 0) {
        const { error: campaignsError } = await supabase
          .from("campaign_requirements")
          .insert(desiredCampaignIds.map((campaignId) => ({
            requirement_id: data.id,
            campaign_id: campaignId,
          })))
        if (campaignsError) {
          return { error: `Failed to update requirement campaigns: ${campaignsError.message}` }
        }
      }
    }

    revalidatePath("/requirements")
    revalidatePath(`/requirements/${data.id}`)
    return { data: requirement }
  } catch {
    return { error: 'Save not confirmed. Refresh the requirement before trying again.' }
  }
}

export async function deleteRequirement(id: string) {
  return deleteRequirementRecord(id)
} 