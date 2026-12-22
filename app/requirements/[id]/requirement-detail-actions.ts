"use client"

import { toast } from "sonner"
import { deleteRequirement,updateCompletionStatus,updateRequirement,updateRequirementPriority,updateRequirementStatus } from "../actions"

import { resolveRelationId } from "@/app/commerce/resolve-relation"

import { COMPLETION_STATUS,REQUIREMENT_STATUS,type CompletionStatusType,type RequirementStatusType } from "./requirement-detail-types"
import { htmlToMarkdown } from "./requirement-markdown"
import type { RequirementState } from "./use-requirement-state"
export function createRequirementDetailActions(state: RequirementState, loadRequirement: () => Promise<void>) {
  const { params, router, requirement, setIsEditing, setIsSaving, setIsBuilding, nodes, connections, unsavedChanges, editForm, setEditForm } = state
  // Handle update requirement status
  const handleUpdateStatus = async (status: RequirementStatusType, build = false) => {
    if (!requirement || state.isSaving || state.isBuilding || requirement.id !== params.id) return false
    if (unsavedChanges && !build) {
      toast.error('Save your changes before changing status.')
      return false
    }
    try {
      setIsSaving(true)
      const updatedAt = unsavedChanges ? await saveDraft() : requirement.updatedAt
      if (!updatedAt) {
        if (!unsavedChanges) toast.error('Refresh the requirement before changing status.')
        return false
      }
      const result = await updateRequirementStatus(requirement.id, status, {
        siteId: requirement.siteId, status: requirement.status, completionStatus: requirement.completionStatus, updatedAt,
      }, build)
      if (!result.data) {
        toast.error(result.error || 'Status change not confirmed. Refresh before trying again.')
        if (unsavedChanges) await loadRequirement()
        return false
      }
      toast.success(result.data.reopened ? 'Requirement reopened. Execution has not been confirmed.'
        : build ? 'Build requested. Check agent activity for progress.' : `Status updated to ${status}`)
      await loadRequirement()
      return true
    } catch {
      toast.error('Status change not confirmed. Refresh before trying again.')
      return false
    } finally {
      setIsSaving(false)
    }
  }

  // Handle update completion status
  const handleUpdateCompletionStatus = async (completionStatus: CompletionStatusType) => {
    if (!requirement) return
    
    try {
      setIsSaving(true)
      const { error } = await updateCompletionStatus(requirement.id, completionStatus)
      
      if (error) {
        throw new Error(error)
      }
      
      setEditForm(prev => ({ ...prev, completionStatus }))
      toast.success(`Completion status updated to ${completionStatus}`)
      
      // Refresh data
      loadRequirement()
    } catch (error) {
      console.error("Error updating completion status:", error)
      toast.error("Failed to update completion status")
    } finally {
      setIsSaving(false)
    }
  }

  // Handle update priority
  const handleUpdatePriority = async (priority: "high" | "medium" | "low") => {
    if (!requirement) return
    
    try {
      setIsSaving(true)
      const { error } = await updateRequirementPriority(requirement.id, priority)
      
      if (error) {
        throw new Error(error)
      }
      
      setEditForm(prev => ({ ...prev, priority }))
      toast.success(`Priority updated to ${priority}`)
      
      // Refresh data
      loadRequirement()
    } catch (error) {
      console.error("Error updating priority:", error)
      toast.error("Failed to update priority")
    } finally {
      setIsSaving(false)
    }
  }

  // Handle mark as done (both status and completion)
  const handleMarkAsDone = async () => {
    if (!requirement) return
    
    try {
      setIsSaving(true)
      
      // Update both status and completion status
      if (!await handleUpdateStatus(REQUIREMENT_STATUS.DONE)) return
      await handleUpdateCompletionStatus(COMPLETION_STATUS.COMPLETED)
      
      toast.success("Requirement marked as done")
    } catch (error) {
      console.error("Error marking as done:", error)
      toast.error("Failed to mark as done")
    } finally {
      setIsSaving(false)
    }
  }

  // Handle reject (both status and completion)
  const handleReject = async () => {
    if (!requirement) return
    
    try {
      setIsSaving(true)
      
      // Update both status and completion status
      if (!await handleUpdateStatus(REQUIREMENT_STATUS.CANCELED)) return
      await handleUpdateCompletionStatus(COMPLETION_STATUS.REJECTED)
      
      toast.success("Requirement rejected")
    } catch (error) {
      console.error("Error rejecting requirement:", error)
      toast.error("Failed to reject requirement")
    } finally {
      setIsSaving(false)
    }
  }

  const saveDraft = async (): Promise<string | null> => {
    if (!requirement || requirement.id !== params.id) return null
    try {
      // Convert HTML instructions back to markdown for storage (we'll use the outsourceInstructions if we're on the outsource tab)
      // Since outsourceInstructions is just plain text, we don't need to convert it, but we should make sure we're saving the right one
      const markdownInstructions = editForm.outsourceInstructions || htmlToMarkdown(editForm.instructions);
      
      let resolvedCampaignId = editForm.campaign_id;
      if (editForm.campaignValue !== undefined) {
        const { id, error } = await resolveRelationId("campaign", editForm.campaignValue, requirement.siteId);
        if (error) throw new Error(error);
        resolvedCampaignId = id || "";
      }

      const { data, error } = await updateRequirement({
        id: requirement.id,
        siteId: requirement.siteId,
        updatedAt: requirement.updatedAt,
        title: editForm.title,
        description: editForm.description,
        type: editForm.type,
        priority: editForm.priority,
        source: editForm.source,
        budget: editForm.budget,
        segments: editForm.segments,
        campaigns: resolvedCampaignId ? [resolvedCampaignId] : [],
        campaign_id: resolvedCampaignId,
        outsourceInstructions: markdownInstructions,
        workflow: { workflow_nodes: nodes, workflow_connections: connections }
      })
      
      if (error || data?.id !== requirement.id || !data.updated_at) throw new Error('Draft not confirmed')

      // The server action already reconciled the submitted segment IDs.
      setIsEditing(false)
      toast.success("Requirement updated successfully")
      
      // Dispatch event to notify the requirement was saved successfully
      window.dispatchEvent(new CustomEvent('requirement:saved'));
      
      return data.updated_at
    } catch {
      toast.error('Save not confirmed. Refresh the requirement before trying again.')
      return null
    }
  }

  const handleSaveChanges = async (): Promise<boolean> => {
    if (state.isSaving || state.isBuilding) return false
    setIsSaving(true)
    try {
      if (!await saveDraft()) return false
      await loadRequirement()
      return true
    } finally {
      setIsSaving(false)
    }
  }

  // Add handleDeleteRequirement function
  const handleDeleteRequirement = async () => {
    try {
      const result = await deleteRequirement(requirement!.id)
      
      if (result.error) {
        throw new Error(result.error)
      }
      
      toast.success("Requirement deleted successfully")
      router.push('/requirements') // Redirect to requirements list page
    } catch (error) {
      console.error("Error deleting requirement:", error)
      toast.error(error instanceof Error ? error.message : "Failed to delete requirement")
    }
  }

  const handleBuildRequirement = async () => {
    if (state.isSaving || state.isBuilding || !requirement) return
    setIsBuilding(true)
    try {
      if (await handleUpdateStatus('in-progress', true)) router.push('/requirements')
    } finally {
      setIsBuilding(false)
    }
  };

  // Sync state with TopBarActions
  return { handleUpdateStatus, handleUpdateCompletionStatus, handleUpdatePriority, handleMarkAsDone, handleReject, handleSaveChanges, handleDeleteRequirement, handleBuildRequirement }
}
